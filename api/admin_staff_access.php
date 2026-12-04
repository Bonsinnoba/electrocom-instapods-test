<?php
require_once __DIR__.'/../app/db.php';require_once __DIR__.'/../app/security.php';require_once __DIR__.'/../app/staff_access.php';require_once __DIR__.'/../app/admin_review_pickup.php';
header('Cache-Control: no-store');$actor=requireRole(['super'],$pdo);
function accessView(PDO $pdo): array {
    $p=$pdo->query('SELECT * FROM staff_access_policy WHERE id=1')->fetch(PDO::FETCH_ASSOC);$p['weekly']=json_decode($p['weekly_json'],true);unset($p['weekly_json']);
    $users=$pdo->query("SELECT id,name,role FROM users WHERE status='Active' AND role<>'customer' AND role<>'super' ORDER BY name,id")->fetchAll(PDO::FETCH_ASSOC);
    $overrides=$pdo->query('SELECT * FROM staff_access_overrides ORDER BY user_id')->fetchAll(PDO::FETCH_ASSOC);foreach($overrides as &$o){$o['weekly']=$o['weekly_json']===null?null:json_decode($o['weekly_json'],true);unset($o['weekly_json']);}
    return ['policy'=>$p,'staff'=>$users,'overrides'=>$overrides,'timezone'=>'Africa/Accra'];
}
try{
    if($_SERVER['REQUEST_METHOD']==='GET')sendResponse(true,'Staff access policy loaded.',accessView($pdo));
    if($_SERVER['REQUEST_METHOD']!=='POST')sendResponse(false,'Method not allowed.',null,405);
    checkRateLimit($pdo,5,300,'staff_access_change');$b=json_decode(file_get_contents('php://input'),true);if(!is_array($b))throw new InvalidArgumentException('Provide a JSON request.');
    $q=$pdo->prepare('SELECT password_hash FROM users WHERE id=?');$q->execute([$actor]);$hash=$q->fetchColumn();
    if(!is_string($b['password']??null)||strlen($b['password'])>1024||!is_string($hash)||!verifyPassword($b['password'],$hash))sendResponse(false,'Verify your current password to change staff access.',null,403);
    $reason=workflowReason($b);$pdo->beginTransaction();$p=$pdo->query('SELECT * FROM staff_access_policy WHERE id=1 FOR UPDATE')->fetch(PDO::FETCH_ASSOC);
    if(adminWholeNumber($b['expected_version']??null,'Policy version')!==(int)$p['version'])throw new InvalidArgumentException('Staff access changed. Reload before saving.');
    $target=null;
    if(($b['action']??'')==='policy'){
        if(!is_bool($b['enabled']??null)||!is_bool($b['closed']??null))throw new InvalidArgumentException('Use explicit schedule and closure choices.');$weekly=staffWeeklyValid($b['weekly']??null);
        if($b['enabled']&&!$weekly&&!$b['closed'])throw new InvalidArgumentException('Choose an opening window before enabling the schedule.');
        $pdo->prepare('UPDATE staff_access_policy SET enabled=?,closed=?,weekly_json=?,version=version+1,updated_at=? WHERE id=1')->execute([(int)$b['enabled'],(int)$b['closed'],json_encode($weekly),gmdate('Y-m-d H:i:s')]);
    }elseif(($b['action']??'')==='override'){
        $target=adminWholeNumber($b['user_id']??null,'Staff account',1);$q=$pdo->prepare("SELECT role FROM users WHERE id=? AND status='Active' FOR UPDATE");$q->execute([$target]);$role=$q->fetchColumn();if(!$role||in_array($role,['super','customer'],true))throw new InvalidArgumentException('Choose an active employee account. Super administrators retain recovery access.');
        $times=[];foreach(['blocked_until','allowed_until'] as $k){$v=$b[$k]??'';if($v===''||$v===null){$times[$k]=null;continue;}if(!is_string($v))throw new InvalidArgumentException('Use a valid expiry.');$date=DateTimeImmutable::createFromFormat('!Y-m-d\TH:i',$v,new DateTimeZone('Africa/Accra'));if(!$date||$date->format('Y-m-d\TH:i')!==$v||$date->getTimestamp()<=time()||$date->getTimestamp()>time()+($k==='allowed_until'?86400:2592000))throw new InvalidArgumentException('Overtime must expire within 24 hours; temporary blocks within 30 days.');$times[$k]=$date->format('Y-m-d H:i:s');}
        if($times['allowed_until']&&$times['blocked_until'])throw new InvalidArgumentException('Choose temporary access or a block, not both.');
        $weekly=($b['weekly']??null)===null?null:staffWeeklyValid($b['weekly']);
        $pdo->prepare('DELETE FROM staff_access_overrides WHERE user_id=?')->execute([$target]);
        $pdo->prepare('INSERT INTO staff_access_overrides(user_id,blocked_until,allowed_until,weekly_json,reason,updated_by,updated_at) VALUES(?,?,?,?,?,?,?)')->execute([$target,$times['blocked_until'],$times['allowed_until'],$weekly===null?null:json_encode($weekly),$reason,$actor,gmdate('Y-m-d H:i:s')]);
        $pdo->exec('UPDATE staff_access_policy SET version=version+1 WHERE id=1');
    }else throw new InvalidArgumentException('Choose a policy or individual access change.');
    $staff=$pdo->query("SELECT id,role FROM users WHERE role<>'customer' AND role<>'super'")->fetchAll(PDO::FETCH_ASSOC);
    foreach($staff as $u)if($target===(int)$u['id']||!staffAccessAllowed($pdo,(int)$u['id'],$u['role']))$pdo->prepare('UPDATE admin_pin_sessions SET revoked_at=COALESCE(revoked_at,?) WHERE user_id=?')->execute([gmdate('Y-m-d H:i:s'),$u['id']]);
    workflowAudit($pdo,$actor,'staff_access.'.($b['action']??''),'staff_access',$target??1,['reason'=>$reason,'version'=>(int)$p['version']+1,'target'=>$target]);$pdo->commit();sendResponse(true,'Staff access updated. Affected sessions must sign in again.',accessView($pdo));
}catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();error_log('Staff access update: '.$e->getMessage());sendResponse(false,$e instanceof InvalidArgumentException?$e->getMessage():'Unable to update staff access.',null,$e instanceof InvalidArgumentException?409:503);}
