<?php
function startOAuthFlowSession(): void {
    if(session_status()!==PHP_SESSION_ACTIVE){session_name(($GLOBALS['config']['APP_ENV']??'production')==='production'?'__Host-ehub_oauth_flow':'ehub_oauth_flow');session_start(['use_strict_mode'=>1,'use_only_cookies'=>1,'cookie_secure'=>($GLOBALS['config']['APP_ENV']??'production')==='production','cookie_httponly'=>true,'cookie_samesite'=>'Lax','cookie_lifetime'=>600,'cookie_path'=>'/','cookie_domain'=>'']);}
}
function rememberOAuthFlow(string $state,string $provider,string $verifier): void {
    startOAuthFlowSession();$_SESSION['flows']=array_filter($_SESSION['flows']??[],fn($v)=>($v['expires_at']??0)>time());
    $_SESSION['flows']=array_slice($_SESSION['flows'],-4,null,true);
    $_SESSION['flows'][hash('sha256',$state)]=['provider'=>$provider,'verifier'=>$verifier,'expires_at'=>time()+600];session_write_close();
}
function consumeOAuthFlow(mixed $state,string $provider): ?string {
    startOAuthFlowSession();$key=is_string($state)&&strlen($state)<=256?hash('sha256',$state):'';$flow=$_SESSION['flows'][$key]??null;unset($_SESSION['flows'][$key]);session_write_close();
    return $flow && $flow['provider']===$provider && $flow['expires_at']>time() ? $flow['verifier'] : null;
}
