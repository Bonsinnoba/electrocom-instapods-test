<?php
/** Transactional outreach is deduplicated in the same queue transaction as the shortage. */
function shortageOutreach(PDO $pdo,array $s,string $stage): void {
    $q=$pdo->prepare('SELECT email,phone,email_notif,sms_tracking FROM users WHERE id=?');$q->execute([$s['user_id']]);$u=$q->fetch(PDO::FETCH_ASSOC);if(!$u)return;
    $config=$GLOBALS['config']??[];$base=rtrim($config['APP_URL']??'','/');$link=$base.'/notifications?order_id='.(int)$s['order_id'];
    $message='Order #'.$s['order_id'].': inspection confirmed an unavailable item. Choose a replacement (including a lower-price item with a balance refund), top up, or request a refund. Review securely: '.$link.'. Sign in to your customer account. We will not substitute without your approval.';
    if($stage==='reminder')$message='Reminder: '.$message;
    $queued=false;
    foreach(['email','sms'] as $channel){
        if($stage==='reminder'){$first=$pdo->prepare("SELECT q.created_at FROM shortage_outreach x JOIN notification_queue q ON q.id=x.queue_id WHERE x.shortage_id=? AND x.stage='initial' AND x.channel=?");$first->execute([$s['id'],$channel]);$queuedAt=$first->fetchColumn();if(!$queuedAt||time()-strtotime($queuedAt.' UTC')<7200)continue;}
        $q=$pdo->prepare('SELECT * FROM shortage_outreach WHERE shortage_id=? AND stage=? AND channel=?');$q->execute([$s['id'],$stage,$channel]);$record=$q->fetch(PDO::FETCH_ASSOC);
        if($record&&$record['status']!=='blocked_configuration'){if($record['queue_id'])$queued=true;continue;}
        $recipient=$channel==='email'?$u['email']:$u['phone'];$enabled=(int)($u[$channel==='email'?'email_notif':'sms_tracking']??0)===1;
        $ready=$channel==='email'?filter_var($config['EMAIL_SMTP_ENABLED']??true,FILTER_VALIDATE_BOOLEAN)&&!empty($config['SMTP_HOST'])&&!empty($config['SMTP_USER'])&&!empty($config['SMTP_PASS']):!empty($config['SMS_CLIENT_ID'])&&!empty($config['SMS_CLIENT_SECRET']);
        $valid=$channel==='email'?filter_var($recipient,FILTER_VALIDATE_EMAIL):preg_match('/^\+?[0-9 ()-]{7,24}$/D',(string)$recipient);
        $status=!$enabled?'not_enabled':(!$valid?'missing_contact':(!$ready||!filter_var($base,FILTER_VALIDATE_URL)?'blocked_configuration':'queued'));
        $queueId=null;
        $channelMessage=$channel==='sms'?(($stage==='reminder'?'Reminder: ':'').'Order #'.$s['order_id'].' needs your replacement/refund choice. Sign in: '.$link):$message;
        if($status==='queued'){$pdo->prepare("INSERT INTO notification_queue(type,recipient,subject,message,payload) VALUES(?,?,?,?,?)")->execute([$channel,$recipient,'Order #'.$s['order_id'].' needs your choice',$channelMessage,json_encode(['category'=>'order_action','order_id'=>(int)$s['order_id'],'shortage_id'=>(int)$s['id'],'stage'=>$stage])]);$queueId=(int)$pdo->lastInsertId();$queued=true;}
        $now=gmdate('Y-m-d H:i:s');
        if($record)$pdo->prepare('UPDATE shortage_outreach SET status=?,queue_id=?,updated_at=? WHERE id=?')->execute([$status,$queueId,$now,$record['id']]);
        else $pdo->prepare('INSERT INTO shortage_outreach(shortage_id,stage,channel,status,queue_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?)')->execute([$s['id'],$stage,$channel,$status,$queueId,$now,$now]);
    }
    if(!$queued)shortageFollowup($pdo,$s,'no_contact','No enabled, configured customer contact channel is available. Arrange an order follow-up.');
}
function shortageJobEligible(PDO $pdo,array $item): bool {
    $tags=json_decode($item['payload']??'{}',true);if(($tags['category']??'')!=='order_action')return true;
    if(!in_array($item['type'],['email','sms'],true))return false;
    $q=$pdo->prepare("SELECT s.order_id,s.state,o.status order_status,u.email,u.phone,u.email_notif,u.sms_tracking,u.status user_status FROM picking_shortages s JOIN orders o ON o.id=s.order_id JOIN users u ON u.id=s.user_id JOIN shortage_outreach x ON x.shortage_id=s.id WHERE s.id=? AND x.queue_id=? AND x.channel=? AND x.stage=?");$q->execute([(int)($tags['shortage_id']??0),$item['id'],$item['type'],$tags['stage']??'']);$r=$q->fetch(PDO::FETCH_ASSOC);
    if(!$r||$r['state']!=='awaiting_customer'||$r['order_status']!=='processing'||$r['user_status']!=='Active'||(int)$r['order_id']!==(int)($tags['order_id']??0))return false;
    return $item['type']==='email'?(int)$r['email_notif']===1&&strcasecmp(trim($r['email']),trim($item['recipient']))===0:(int)$r['sms_tracking']===1&&trim($r['phone'])===trim($item['recipient']);
}
function shortageFollowup(PDO $pdo,array $s,string $stage,string $reason): void {
    $q=$pdo->prepare('SELECT id FROM shortage_outreach WHERE shortage_id=? AND stage=? AND channel=?');$q->execute([$s['id'],$stage,'staff']);if($q->fetchColumn())return;
    $now=gmdate('Y-m-d H:i:s');$pdo->prepare("INSERT INTO shortage_outreach(shortage_id,stage,channel,status,created_at,updated_at) VALUES(?,?,'staff','followup_required',?,?)")->execute([$s['id'],$stage,$now,$now]);
    $pdo->prepare("INSERT INTO notifications(user_id,title,message,type,audience,recipient_role) SELECT id,'Customer order follow-up',?,'order','staff',role FROM users WHERE status='Active' AND role IN ('super','store_manager')")->execute(['Order #'.$s['order_id'].': '.$reason.' No replacement has been approved.']);
}
function shortageOutreachDue(PDO $pdo): void {
    $q=$pdo->query("SELECT s.* FROM picking_shortages s JOIN orders o ON o.id=s.order_id WHERE s.state='awaiting_customer' AND o.status='processing' ORDER BY COALESCE((SELECT MAX(x.updated_at) FROM shortage_outreach x WHERE x.shortage_id=s.id),s.created_at),s.id LIMIT 200");
    foreach($q->fetchAll(PDO::FETCH_ASSOC)as$s){shortageOutreach($pdo,$s,'initial');$age=time()-strtotime($s['created_at'].' UTC');if($age>=7200)shortageOutreach($pdo,$s,'reminder');if($age>=14400)shortageFollowup($pdo,$s,'unanswered','The shortage decision has been unanswered for four hours. Contact the customer.');$failed=$pdo->prepare("SELECT COUNT(*) FROM shortage_outreach x JOIN notification_queue q ON q.id=x.queue_id WHERE x.shortage_id=? AND q.status='failed'");$failed->execute([$s['id']]);if($failed->fetchColumn())shortageFollowup($pdo,$s,'delivery_failed','An external order-action message failed. Contact the customer.');$pdo->prepare('UPDATE shortage_outreach SET updated_at=? WHERE shortage_id=?')->execute([gmdate('Y-m-d H:i:s'),$s['id']]);}
}
