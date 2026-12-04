<?php
/** Server-owned staff access windows. Customer sessions and service workers remain independent. */
function staffWeeklyValid(mixed $weekly): array {
    if(!is_array($weekly)||count($weekly)>7)throw new InvalidArgumentException('Provide at most seven weekday windows.');
    $out=[];$seen=[];
    foreach($weekly as $w){if(!is_array($w)||!is_int($w['day']??null)||$w['day']<0||$w['day']>6||isset($seen[$w['day']]))throw new InvalidArgumentException('Choose each weekday once (Sunday is 0).');
        foreach(['start','end'] as $k)if(!is_string($w[$k]??null)||!preg_match('/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/D',$w[$k]))throw new InvalidArgumentException('Use HH:MM for access windows.');
        if($w['start']===$w['end'])throw new InvalidArgumentException('Opening and closing times must differ.');$seen[$w['day']]=true;$out[]=['day'=>$w['day'],'start'=>$w['start'],'end'=>$w['end']];
    }return $out;
}
function staffWithinWindow(array $weekly,?DateTimeImmutable $now=null): bool {
    $now=($now??new DateTimeImmutable('now',new DateTimeZone('Africa/Accra')))->setTimezone(new DateTimeZone('Africa/Accra'));
    $day=(int)$now->format('w');$minute=(int)$now->format('H')*60+(int)$now->format('i');
    foreach($weekly as $w){$start=(int)substr($w['start'],0,2)*60+(int)substr($w['start'],3);$end=(int)substr($w['end'],0,2)*60+(int)substr($w['end'],3);
        if($start<$end&&$day===$w['day']&&$minute>=$start&&$minute<$end)return true;
        if($start>$end&&(($day===$w['day']&&$minute>=$start)||($day===($w['day']+1)%7&&$minute<$end)))return true;
    }return false;
}
function staffAccessAllowed(PDO $pdo,int $user,string $role,?DateTimeImmutable $now=null): bool {
    if($role==='super'||$role==='customer')return true;
    $p=$pdo->query('SELECT * FROM staff_access_policy WHERE id=1')->fetch(PDO::FETCH_ASSOC);if(!$p)throw new RuntimeException('Staff access policy is unavailable.');
    $q=$pdo->prepare('SELECT * FROM staff_access_overrides WHERE user_id=?');$q->execute([$user]);$o=$q->fetch(PDO::FETCH_ASSOC);$time=$now?$now->getTimestamp():time();
    if($o&&!empty($o['blocked_until'])&&strtotime($o['blocked_until'].' UTC')>$time)return false;
    if($o&&!empty($o['allowed_until'])&&strtotime($o['allowed_until'].' UTC')>$time)return true;
    if((int)$p['closed'])return false;
    if($o&&$o['weekly_json']!==null)return staffWithinWindow(json_decode($o['weekly_json'],true,512,JSON_THROW_ON_ERROR),$now);
    if(!(int)$p['enabled'])return true;
    return staffWithinWindow(json_decode($p['weekly_json'],true,512,JSON_THROW_ON_ERROR),$now);
}
function staffAccessEnforce(PDO $pdo,int $user,string $role,bool $die=true): bool {
    if(staffAccessAllowed($pdo,$user,$role))return true;
    $pdo->prepare('UPDATE admin_pin_sessions SET revoked_at=COALESCE(revoked_at,?) WHERE user_id=?')->execute([gmdate('Y-m-d H:i:s'),$user]);
    if($die)sendResponse(false,'Staff access is closed for your account. Contact the super administrator about an approved access window.',['code'=>'STAFF_ACCESS_CLOSED'],403);
    return false;
}
