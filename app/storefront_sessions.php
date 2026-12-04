<?php
/** Server-owned storefront session families. Refresh/read never counts as input. */
const STORE_SESSION_SECONDS = 7 * 24 * 60 * 60;
const STORE_IDLE_SECONDS = 4 * 60 * 60;
function createStorefrontSession(PDO $pdo, int $userId, string $refresh): array {
    $id=bin2hex(random_bytes(32));$now=gmdate('Y-m-d H:i:s');
    $pdo->prepare('INSERT INTO storefront_sessions (id,user_id,refresh_hash,created_at,expires_at,last_activity_at) VALUES (?,?,?,?,?,?)')->execute([$id,$userId,hashRefreshToken($refresh),$now,gmdate('Y-m-d H:i:s',time()+STORE_SESSION_SECONDS),$now]);
    return readStorefrontSession($pdo,$userId,$id);
}
function readStorefrontSession(PDO $pdo,int $userId,?string $id,bool $die=true,bool $lock=false): ?array {
    $q=$pdo->prepare('SELECT * FROM storefront_sessions WHERE id=? AND user_id=?'.($lock?' FOR UPDATE':''));$q->execute([$id??'',$userId]);$s=$q->fetch(PDO::FETCH_ASSOC);
    if(!$s || $s['revoked_at'] || strtotime($s['expires_at'].' UTC')<=time() || strtotime($s['last_activity_at'].' UTC')+STORE_IDLE_SECONDS<=time()) {
        if($die)sendResponse(false,'Your session has ended. Sign in again.',null,401);
        return null;
    }
    return $s;
}
function storefrontSessionView(array $s): array {
    return ['expires_at'=>strtotime($s['expires_at'].' UTC')*1000,'idle_expires_at'=>(strtotime($s['last_activity_at'].' UTC')+STORE_IDLE_SECONDS)*1000,'server_time'=>time()*1000];
}
function storeRefreshCookie(string $refresh,array $s): void {
    $secure=($GLOBALS['config']['APP_ENV']??'production')==='production';
    $options=['expires'=>strtotime($s['expires_at'].' UTC'),'path'=>'/','secure'=>$secure,'httponly'=>true,'samesite'=>'Strict'];
    setcookie(refreshCookieName('storefront'),$refresh,$options);
    foreach(['ehub_session','ehub_store_session','ehub_refresh_token', ...(refreshCookieName('storefront')!=='ehub_store_refresh_token'?['ehub_store_refresh_token']:[])] as $old)setcookie($old,'',array_replace($options,['expires'=>time()-3600]));
}
/** Used by OAuth, verification and recovery after their own identity checks. */
function issueStorefrontLogin(PDO $pdo,int $userId,string $role): array {
    interfaceRequestAllowed('storefront');
    $refresh=generateRefreshToken();$pdo->beginTransaction();
    try {storeRefreshToken($pdo,$userId,$refresh,null,getClientIP(),$_SERVER['HTTP_USER_AGENT']??'');$s=createStorefrontSession($pdo,$userId,$refresh);$pdo->commit();}
    catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();throw $e;}
    storeRefreshCookie($refresh,$s);
    return ['session_id'=>$s['id'],'access_token'=>generateAccessToken($userId,$role,null,'storefront',$s['id']),'storefront_session'=>storefrontSessionView($s)];
}
