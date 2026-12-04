<?php
require_once __DIR__.'/../app/db.php';require_once __DIR__.'/../app/security.php';require_once __DIR__.'/../app/picking_workflow.php';require_once __DIR__.'/../app/shortage_workflow.php';require_once __DIR__.'/../app/payments.php';
header('Cache-Control: no-store');
$user=authenticate($pdo);if(($GLOBALS['authenticated_app']??'')!=='storefront')sendResponse(false,'Use your storefront account for this order decision.',null,403);
try {
 if($_SERVER['REQUEST_METHOD']==='GET'){
  pickingLock($pdo);shortageExpireReservations($pdo);$q=$pdo->prepare("SELECT s.*,o.order_number,o.status order_status FROM picking_shortages s JOIN orders o ON o.id=s.order_id WHERE s.user_id=? AND s.state IN ('awaiting_customer','reserved','refund_requested') ORDER BY s.id DESC LIMIT 50");$q->execute([$user]);$rows=$q->fetchAll(PDO::FETCH_ASSOC);
  foreach($rows as &$s){$original=json_decode($s['original_json'],true);$s['product_name']=$original['name'];$s['original_variant']=$original['variant_sku']??null;$s['options']=$s['order_status']==='processing'?shortageOptions($pdo,$s):[];$s['topup_available']=!empty($config['PAYSTACK_SECRET']);unset($s['original_json'],$s['choice_hash'],$s['choice_key'],$s['inspector_id'],$s['user_id'],$s['line_id'],$s['replacement_line_id'],$s['stock_held'],$s['authorization_url']);}unset($s);$pdo->commit();sendResponse(true,'Verified shortages loaded.',$rows);
 }
 if($_SERVER['REQUEST_METHOD']!=='POST')sendResponse(false,'Method not allowed.',null,405);
 $body=json_decode(file_get_contents('php://input'),true);if(!is_array($body))throw new InvalidArgumentException('A JSON request is required.');$action=$body['action']??'';
 if($action==='verify'){
  $reference=is_string($body['reference']??null)?$body['reference']:'';$q=$pdo->prepare('SELECT reference FROM picking_topups WHERE reference=? AND user_id=?');$q->execute([$reference,$user]);if(!$q->fetchColumn())throw new InvalidArgumentException('Payment reference not found.');
  $payment=verifyPaystackTransaction($reference,$config);pickingLock($pdo);$reply=shortageVerifyPayment($pdo,$reference,$payment);pickingScheduleLocked($pdo);$pdo->commit();sendResponse(true,$reply['status']==='verified'?'Payment verified. Your replacement is queued for picking.':'Payment recorded for refund review. No replacement was released.',$reply);
 }
 $id=adminWholeNumber($body['id']??null,'Shortage',1);pickingLock($pdo);shortageExpireReservations($pdo);
 $q=$pdo->prepare('SELECT s.*,o.status order_status,u.email FROM picking_shortages s JOIN orders o ON o.id=s.order_id JOIN users u ON u.id=s.user_id WHERE s.id=? AND s.user_id=? FOR UPDATE');$q->execute([$id,$user]);$s=$q->fetch(PDO::FETCH_ASSOC);if(!$s)throw new InvalidArgumentException('Shortage not found.');
 if($action==='pay'){
  if($s['state']!=='reserved'||!$s['topup_cents']||strtotime($s['reserved_until'].' UTC')<=time())throw new InvalidArgumentException('Choose a fresh replacement reservation.');
  $pdo->commit();$url=shortageInitializePayment($s,$config);sendResponse(true,'Continue to secure payment.',['authorization_url'=>$url,'reference'=>$s['reference']]);
 }
 $key=$body['operation_key']??'';if(!is_string($key)||!preg_match('/^[a-zA-Z0-9-]{20,64}$/D',$key))throw new InvalidArgumentException('A stable decision key is required.');$hash=hash('sha256',json_encode($body));
 if($s['choice_key']===$key){if(!hash_equals($s['choice_hash'],$hash))throw new InvalidArgumentException('Retry the original decision.');$pdo->commit();sendResponse(true,'Decision already recorded.',['state'=>$s['state'],'reference'=>$s['reference']]);}
 if($s['order_status']!=='processing'||!in_array($s['state'],['awaiting_customer','reserved'],true))throw new InvalidArgumentException('This order decision is no longer available.');
 if($action==='refund'){
  shortageReleaseStock($pdo,$s);shortageRemoveOriginal($pdo,$s);$pdo->prepare("UPDATE picking_shortages SET state='refund_requested',choice_key=?,choice_hash=? WHERE id=?")->execute([$key,$hash,$id]);shortageRequeue($pdo,(int)$s['order_id']);
  pickingEvent($pdo,(int)$s['order_id'],'stock_exception','Your refund request for the unavailable quantity is awaiting payment processing.');
  $pdo->prepare("INSERT INTO notifications(user_id,title,message,type,audience,recipient_role) SELECT id,'Shortage refund requested',?,'info','staff',role FROM users WHERE role IN ('super','store_manager')")->execute(['Order #'.$s['order_id'].' needs a refund of GHS '.number_format($s['credit_cents']/100,2).' for inspected missing stock. Use Returns → find this order → refund.']);
  $pdo->commit();sendResponse(true,'Refund requested for the missing quantity. This is not confirmation of a completed payout.',['state'=>'refund_requested']);
 }
 if($action!=='replace')throw new InvalidArgumentException('Choose a replacement or refund.');if($s['state']==='reserved')throw new InvalidArgumentException('Finish the reserved payment, request a refund, or wait for the reservation to expire before choosing again.');
 $original=json_decode($s['original_json'],true);$q=$pdo->prepare('SELECT id FROM products WHERE id=? FOR UPDATE');$q->execute([$original['product_id']]);
 $variant=adminWholeNumber($body['variant_id']??null,'Variant',1);$selected=null;foreach(shortageOptions($pdo,$s)as$option)if($option['variant_id']===$variant)$selected=$option;
 if(!$selected)throw new InvalidArgumentException('This variant is no longer available for the missing quantity.');
 if(adminWholeNumber($body['expected_topup_cents']??null,'Expected top-up')!==$selected['topup_cents'])throw new InvalidArgumentException('The replacement price changed. Refresh and review it.');
 if($selected['topup_cents']>0&&empty($config['PAYSTACK_SECRET']))throw new InvalidArgumentException('Top-up payments are not configured. Choose an equal-price option or request a refund.');
 $q=$pdo->prepare('UPDATE products SET stock_quantity=stock_quantity-? WHERE id=? AND stock_quantity>=?');$q->execute([$s['quantity'],$original['product_id'],$s['quantity']]);if($q->rowCount()!==1)throw new InvalidArgumentException('Stock changed.');
 $q=$pdo->prepare('UPDATE product_variants SET stock_quantity=stock_quantity-? WHERE id=? AND product_id=? AND stock_quantity>=?');$q->execute([$s['quantity'],$variant,$original['product_id'],$s['quantity']]);if($q->rowCount()!==1)throw new InvalidArgumentException('Variant stock changed.');
 $original['payer_email']=$s['email'];$original['replacement_base_cents']=$selected['base_cents'];$original['replacement_snapshot']=['sku'=>$selected['sku'],'attributes'=>$selected['attributes']];$pdo->prepare('UPDATE picking_shortages SET original_json=? WHERE id=?')->execute([json_encode($original),$id]);$s['original_json']=json_encode($original);
 $reference='ec-shortage-'.bin2hex(random_bytes(16));$expires=gmdate('Y-m-d H:i:s',time()+1200);
 $pdo->prepare("UPDATE picking_shortages SET state='reserved',replacement_variant_id=?,quote_cents=?,topup_cents=?,reference=?,reserved_until=?,stock_held=1,choice_key=?,choice_hash=? WHERE id=?")->execute([$variant,$selected['replacement_cents'],$selected['topup_cents'],$reference,$expires,$key,$hash,$id]);
 $s=array_replace($s,['state'=>'reserved','replacement_variant_id'=>$variant,'quote_cents'=>$selected['replacement_cents'],'topup_cents'=>$selected['topup_cents'],'reference'=>$reference,'reserved_until'=>$expires,'stock_held'=>1]);
 if($s['topup_cents']===0){shortageApplyReplacement($pdo,$s);pickingScheduleLocked($pdo);$state='replaced';}else{$pdo->prepare('INSERT INTO picking_topups(reference,shortage_id,user_id,amount_cents,created_at) VALUES(?,?,?,?,?)')->execute([$reference,$id,$user,$s['topup_cents'],gmdate('Y-m-d H:i:s')]);$state='reserved';}
 $pdo->commit();sendResponse(true,$state==='replaced'?'Replacement selected and queued for picking.':'Replacement reserved for 20 minutes. Complete the top-up to continue.',['state'=>$state,'reference'=>$reference,'reserved_until'=>$expires,'topup_cents'=>$s['topup_cents']]);
}catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();error_log('Verified shortage decision: '.$e->getMessage());sendResponse(false,$e instanceof InvalidArgumentException?$e->getMessage():'Unable to complete this decision. Refresh before retrying.',null,$e instanceof InvalidArgumentException?409:503);}
