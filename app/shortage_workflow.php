<?php
/** Verified shortages and replacement reservations. Caller holds the picking queue lock. */
require_once __DIR__.'/checkout.php';
require_once __DIR__.'/inventory_utils.php';
function shortageHold(PDO $pdo,int $order): bool {
    $q=$pdo->prepare("SELECT COUNT(*) FROM picking_shortages WHERE order_id=? AND state IN ('awaiting_customer','reserved','refund_requested','late_refund_due')");$q->execute([$order]);return (int)$q->fetchColumn()>0;
}
function shortagePaidSnapshot(PDO $pdo,int $order): void {
    $q=$pdo->prepare('SELECT COUNT(*) FROM picking_paid_lines WHERE order_id=?');$q->execute([$order]);if($q->fetchColumn())return;
    $q=$pdo->prepare("SELECT COUNT(*) FROM order_returns WHERE order_id=? AND status!='rejected'");$q->execute([$order]);if($q->fetchColumn())throw new InvalidArgumentException('An existing return requires a manager to reconcile this order before a replacement.');
    $q=$pdo->prepare('SELECT id,quantity,price_at_purchase FROM order_items WHERE order_id=? ORDER BY id');$q->execute([$order]);$lines=$q->fetchAll(PDO::FETCH_ASSOC);
    $q=$pdo->prepare('SELECT * FROM order_pricing_breakdowns WHERE order_id=?');$q->execute([$order]);$pricing=$q->fetch(PDO::FETCH_ASSOC);
    if(!$pricing)throw new InvalidArgumentException('A manager must review this legacy order’s original tax and delivery breakdown before a customer financial choice can be created.');
    $sum=array_sum(array_map(fn($l)=>(int)$l['quantity']*(int)round((float)$l['price_at_purchase']*100),$lines));
    if($sum<1||$sum!==(int)$pricing['item_cents'])throw new InvalidArgumentException('The original price breakdown does not match the order lines.');
    $discountLeft=(int)$pricing['discount_cents'];$taxLeft=(int)$pricing['tax_cents'];$net=max(1,$sum-$discountLeft);
    foreach($lines as $i=>$line){$base=(int)$line['quantity']*(int)round((float)$line['price_at_purchase']*100);$last=$i===count($lines)-1;$discount=$last?$discountLeft:min($discountLeft,(int)floor($pricing['discount_cents']*$base/$sum));$discountLeft-=$discount;$tax=$last?$taxLeft:min($taxLeft,(int)floor($pricing['tax_cents']*($base-$discount)/$net));$taxLeft-=$tax;
        $pdo->prepare('INSERT INTO picking_paid_lines(line_id,order_id,quantity,value_cents,base_cents,discount_cents,tax_cents) VALUES(?,?,?,?,?,?,?)')->execute([$line['id'],$order,$line['quantity'],$base-$discount+$tax,$base,$discount,$tax]);}

}
function shortageCreate(PDO $pdo,array $order,array $line,int $quantity,int $inspector): void {
    $q=$pdo->prepare('SELECT id FROM picking_shortages WHERE order_id=? AND line_id=? AND state IN (\'awaiting_customer\',\'reserved\',\'refund_requested\')');$q->execute([$order['order_id'],$line['id']]);if($q->fetchColumn())throw new InvalidArgumentException('This shortage already has a customer decision. Refresh the order.');
    shortagePaidSnapshot($pdo,(int)$order['order_id']);$q=$pdo->prepare('SELECT * FROM picking_paid_lines WHERE line_id=?');$q->execute([$line['id']]);$paid=$q->fetch(PDO::FETCH_ASSOC);
    $allocation=[];foreach(['base_cents','discount_cents','tax_cents']as$field)$allocation[$field]=$quantity===(int)$paid['quantity']?(int)$paid[$field]:(int)floor($paid[$field]*$quantity/max(1,$paid['quantity']));
    $credit=$allocation['base_cents']-$allocation['discount_cents']+$allocation['tax_cents'];
    $q=$pdo->prepare('SELECT * FROM order_pricing_breakdowns WHERE order_id=?');$q->execute([$order['order_id']]);$pricing=$q->fetch(PDO::FETCH_ASSOC);$line['paid_allocation']=$allocation;$line['tax_rate']=(int)$pricing['tax_cents']/max(1,(int)$pricing['item_cents']-(int)$pricing['discount_cents']);
    $pdo->prepare('INSERT INTO picking_shortages(order_id,line_id,user_id,quantity,credit_cents,inspector_id,original_json,created_at) VALUES(?,?,?,?,?,?,?,?)')->execute([$order['order_id'],$line['id'],$order['user_id'],$quantity,$credit,$inspector,json_encode($line),gmdate('Y-m-d H:i:s')]);
    pickingEvent($pdo,(int)$order['order_id'],'stock_exception','Inspection confirmed an unavailable item. Your replacement or refund choice is needed.');
    pickingNotify($pdo,(int)$order['order_id'],'Order action required','Inspection confirmed a shortage in order #'.$order['order_id'].'. Open Notifications to choose an available variant or request a refund.');
}
function shortageOptions(PDO $pdo,array $s): array {
    $original=json_decode($s['original_json'],true);$q=$pdo->prepare("SELECT * FROM products WHERE id=? AND status='active'");$q->execute([$original['product_id']]);$product=$q->fetch(PDO::FETCH_ASSOC);if(!$product)return [];
    $q=$pdo->prepare('SELECT * FROM product_variants WHERE product_id=? AND id<>? ORDER BY id');$q->execute([$original['product_id'],$original['variant_id']??0]);$options=[];
    foreach($q->fetchAll(PDO::FETCH_ASSOC)as$v){$color=variantColor($v);$price=checkoutLinePrice($pdo,$product,['id'=>$product['id'],'variant_id'=>$v['id'],'selected_color'=>$color]);
        $base=(int)round($price*100)*(int)$s['quantity'];$amount=$base+(int)round($base*(float)$original['tax_rate']);
        $held=(int)$s['replacement_variant_id']===(int)$v['id']&&(int)$s['stock_held']===1?(int)$s['quantity']:0;
        $available=min(getAvailableStock($product['id'],$pdo)+$held,availableVariantStock($pdo,(int)$product['id'],$v,(int)$product['stock_quantity'])+$held);
        if($amount<(int)$s['credit_cents']||$available<(int)$s['quantity'])continue;
        $options[]=['variant_id'=>(int)$v['id'],'sku'=>$v['sku'],'attributes'=>json_decode($v['attributes']??'{}',true),'image_url'=>$v['image_url']??$product['image_url']??null,'quantity'=>(int)$s['quantity'],'replacement_cents'=>$amount,'topup_cents'=>$amount-(int)$s['credit_cents'],'base_cents'=>$base,'tax_cents'=>$amount-$base];
    }return $options;
}
function shortageReleaseStock(PDO $pdo,array $s): void {
    if(!(int)$s['stock_held'])return;$original=json_decode($s['original_json'],true);
    $pdo->prepare('UPDATE products SET stock_quantity=stock_quantity+? WHERE id=?')->execute([$s['quantity'],$original['product_id']]);
    $pdo->prepare('UPDATE product_variants SET stock_quantity=stock_quantity+? WHERE id=? AND product_id=?')->execute([$s['quantity'],$s['replacement_variant_id'],$original['product_id']]);
    $pdo->prepare('UPDATE picking_shortages SET stock_held=0 WHERE id=?')->execute([$s['id']]);
}
function shortageExpireReservations(PDO $pdo): void {
    $q=$pdo->prepare("SELECT * FROM picking_shortages WHERE state='reserved' AND reserved_until<?");$q->execute([gmdate('Y-m-d H:i:s')]);
    foreach($q->fetchAll(PDO::FETCH_ASSOC)as$s){shortageReleaseStock($pdo,$s);$pdo->prepare("UPDATE picking_shortages SET state='awaiting_customer',authorization_url=NULL WHERE id=?")->execute([$s['id']]);$pdo->prepare("UPDATE picking_topups SET status='expired' WHERE reference=? AND status='pending'")->execute([$s['reference']]);}
}
function shortageRemoveOriginal(PDO $pdo,array $s): void {
    $q=$pdo->prepare('UPDATE order_items SET quantity=quantity-? WHERE id=? AND order_id=? AND quantity>=?');$q->execute([$s['quantity'],$s['line_id'],$s['order_id'],$s['quantity']]);if($q->rowCount()!==1)throw new InvalidArgumentException('The original order line changed. Contact support.');
    $original=json_decode($s['original_json'],true);$a=$original['paid_allocation'];
    $q=$pdo->prepare('UPDATE picking_paid_lines SET quantity=quantity-?,value_cents=value_cents-?,base_cents=base_cents-?,discount_cents=discount_cents-?,tax_cents=tax_cents-? WHERE line_id=? AND quantity>=? AND value_cents>=?');$q->execute([$s['quantity'],$s['credit_cents'],$a['base_cents'],$a['discount_cents'],$a['tax_cents'],$s['line_id'],$s['quantity'],$s['credit_cents']]);if($q->rowCount()!==1)throw new InvalidArgumentException('The original paid allocation changed.');

}
function shortageRequeue(PDO $pdo,int $order): void {
    $pdo->prepare('DELETE FROM picking_checklists WHERE order_id=?')->execute([$order]);
    $pdo->prepare("UPDATE picking_orders SET stage=?,inspector_id=NULL,inspection_passed_at=NULL,inspection_fingerprint=NULL,packed_at=NULL,version=version+1,updated_at=? WHERE order_id=?")->execute([shortageHold($pdo,$order)?'stock_hold':'correction_wait',gmdate('Y-m-d H:i:s'),$order]);
}
function shortageApplyReplacement(PDO $pdo,array $s): void {
    if($s['state']!=='reserved'||!(int)$s['stock_held']||strtotime($s['reserved_until'].' UTC')<=time())throw new InvalidArgumentException('The replacement reservation has expired.');
    $original=json_decode($s['original_json'],true);$s['replacement_base_cents']=$original['replacement_base_cents'];$q=$pdo->prepare('SELECT * FROM product_variants WHERE id=? AND product_id=?');$q->execute([$s['replacement_variant_id'],$original['product_id']]);$variant=$q->fetch(PDO::FETCH_ASSOC);if(!$variant)throw new InvalidArgumentException('Replacement variant no longer exists.');
    $snap=$original['replacement_snapshot']??null;if(!$snap||$snap['sku']!==$variant['sku']||$snap['attributes']!=json_decode($variant['attributes']??'{}',true))throw new InvalidArgumentException('The reserved variant identity changed. Contact support before any further payment.');
    shortageRemoveOriginal($pdo,$s);
    $q=$pdo->prepare('INSERT INTO order_items(order_id,product_id,quantity,price_at_purchase,variant_id,variant_sku,selected_attributes,selected_color) VALUES(?,?,?,?,?,?,?,?)');$q->execute([$s['order_id'],$original['product_id'],$s['quantity'],$s['replacement_base_cents']/100/$s['quantity'],$variant['id'],$variant['sku'],$variant['attributes'],variantColor($variant)]);$line=(int)$pdo->lastInsertId();
    $pdo->prepare('INSERT INTO picking_paid_lines(line_id,order_id,quantity,value_cents,base_cents,discount_cents,tax_cents) VALUES(?,?,?,?,?,0,?)')->execute([$line,$s['order_id'],$s['quantity'],$s['quote_cents'],$s['replacement_base_cents'],$s['quote_cents']-$s['replacement_base_cents']]);
    $a=$original['paid_allocation'];
    $pdo->prepare('UPDATE orders SET total_amount=total_amount+?,discount_amount=GREATEST(0,discount_amount-?) WHERE id=?')->execute([$s['topup_cents']/100,$a['discount_cents']/100,$s['order_id']]);
    $pdo->prepare('UPDATE order_pricing_breakdowns SET item_cents=item_cents+?,discount_cents=discount_cents-?,tax_cents=tax_cents+? WHERE order_id=?')->execute([$s['replacement_base_cents']-$a['base_cents'],$a['discount_cents'],$s['quote_cents']-$s['replacement_base_cents']-$a['tax_cents'],$s['order_id']]);
    $pdo->prepare("UPDATE picking_shortages SET state='replaced',replacement_line_id=?,stock_held=0,resolved_at=? WHERE id=?")->execute([$line,gmdate('Y-m-d H:i:s'),$s['id']]);
    shortageRequeue($pdo,(int)$s['order_id']);pickingEvent($pdo,(int)$s['order_id'],'picking','Your selected replacement will be picked and independently inspected.');
}
/** Called only with a verified provider response, never a browser success flag. */
function shortageVerifyPayment(PDO $pdo,string $reference,array $payment): array {
    $q=$pdo->prepare('SELECT * FROM picking_topups WHERE reference=? FOR UPDATE');$q->execute([$reference]);$top=$q->fetch(PDO::FETCH_ASSOC);if(!$top)throw new InvalidArgumentException('Unknown top-up reference.');
    if(in_array($top['status'],['verified','late_refund_due'],true))return ['status'=>$top['status']];
    $q=$pdo->prepare('SELECT s.*,u.email,o.status order_status FROM picking_shortages s JOIN users u ON u.id=s.user_id JOIN orders o ON o.id=s.order_id WHERE s.id=? FOR UPDATE');$q->execute([$top['shortage_id']]);$s=$q->fetch(PDO::FETCH_ASSOC);
    $original=json_decode($s['original_json'],true);$payerEmail=($original['payer_email']??null)?:$s['email'];
    $meta=$payment['metadata']??[];if(is_string($meta))$meta=json_decode($meta,true);
    if(($payment['status']??'')!=='success'||($payment['currency']??'')!=='GHS'||($payment['reference']??'')!==$reference||(int)($payment['amount']??0)!==(int)$top['amount_cents']||strtolower($payment['customer']['email']??'')!==strtolower($payerEmail)||(int)($meta['shortage_id']??0)!==(int)$s['id']||(int)($meta['user_id']??0)!==(int)$s['user_id'])throw new InvalidArgumentException('Payment does not match this replacement.');
    $original=json_decode($s['original_json'],true);$snap=$original['replacement_snapshot']??null;$q=$pdo->prepare('SELECT sku,attributes FROM product_variants WHERE id=? AND product_id=?');$q->execute([$s['replacement_variant_id'],$original['product_id']]);$variant=$q->fetch(PDO::FETCH_ASSOC);$identityChanged=!$snap||!$variant||$snap['sku']!==$variant['sku']||$snap['attributes']!=json_decode($variant['attributes']??'{}',true);
    $late=$identityChanged||$s['order_status']!=='processing'||$s['reference']!==$reference||$s['state']!=='reserved'||strtotime($s['reserved_until'].' UTC')<=time();
    $pdo->prepare('UPDATE picking_topups SET status=?,verified_at=? WHERE reference=?')->execute([$late?'late_refund_due':'verified',gmdate('Y-m-d H:i:s'),$reference]);
    if($late){if($s['reference']===$reference&&$s['state']==='reserved'){shortageReleaseStock($pdo,$s);$pdo->prepare("UPDATE picking_shortages SET state='awaiting_customer',authorization_url=NULL WHERE id=?")->execute([$s['id']]);}pickingNotify($pdo,(int)$s['order_id'],'Order action required','A replacement payment arrived after its reservation ended. The payment is recorded for refund review; no replacement has been dispatched.');$pdo->prepare("INSERT INTO notifications(user_id,title,message,type,audience,recipient_role) SELECT id,'Late replacement payment',?,'info','staff',role FROM users WHERE role IN ('super','store_manager')")->execute(['Review top-up '.$reference.' for refund. Amount GHS '.number_format($top['amount_cents']/100,2)]);return ['status'=>'late_refund_due'];}
    shortageApplyReplacement($pdo,$s);return ['status'=>'verified'];
}
function shortageRefundCompleted(PDO $pdo,int $order): void {
    $q=$pdo->prepare("SELECT COALESCE(SUM(credit_cents),0) FROM picking_shortages WHERE order_id=? AND state IN ('refund_requested','refunded')");$q->execute([$order]);$due=(int)$q->fetchColumn();if(!$due)return;
    require_once __DIR__.'/admin_finance_tools.php';$q=$pdo->prepare('SELECT * FROM orders WHERE id=?');$q->execute([$order]);$paidOrder=$q->fetch(PDO::FETCH_ASSOC);
    $q=$pdo->prepare("SELECT COALESCE(SUM(amount),0) FROM refunds WHERE order_id=? AND status='processed'");$q->execute([$order]);if((int)round((float)$q->fetchColumn()*100)<(int)round(adminRefundQuote($pdo,$paidOrder)['confirmed_return_value']*100))return;
    $pdo->prepare("UPDATE picking_shortages SET state='refunded',resolved_at=? WHERE order_id=? AND state='refund_requested'")->execute([gmdate('Y-m-d H:i:s'),$order]);shortageRequeue($pdo,$order);
    $q=$pdo->prepare('SELECT COALESCE(SUM(quantity),0) FROM order_items WHERE order_id=?');$q->execute([$order]);if(!(int)$q->fetchColumn())$pdo->prepare("UPDATE orders SET status='cancelled' WHERE id=?")->execute([$order]);
}

function shortageInitializePayment(array $s,array $config): string {
    if(empty($config['PAYSTACK_SECRET']))throw new InvalidArgumentException('Top-up payments are not configured.');
    if($s['authorization_url'])return $s['authorization_url'];
    $original=json_decode($s['original_json'],true);$payload=['email'=>$original['payer_email']??$s['email'],'amount'=>(string)$s['topup_cents'],'currency'=>'GHS','reference'=>$s['reference'],'callback_url'=>rtrim($config['APP_URL'],'/').'/notifications?shortage_payment='.rawurlencode($s['reference']),'metadata'=>json_encode(['shortage_id'=>(int)$s['id'],'order_id'=>(int)$s['order_id'],'user_id'=>(int)$s['user_id']])];
    $ch=curl_init('https://api.paystack.co/transaction/initialize');curl_setopt_array($ch,[CURLOPT_RETURNTRANSFER=>true,CURLOPT_POST=>true,CURLOPT_POSTFIELDS=>json_encode($payload),CURLOPT_HTTPHEADER=>['Authorization: Bearer '.$config['PAYSTACK_SECRET'],'Content-Type: application/json'],CURLOPT_CONNECTTIMEOUT=>10,CURLOPT_TIMEOUT=>30]);try{$result=json_decode(curl_exec($ch)?:'',true);}finally{curl_close($ch);}
    $url=$result['data']['authorization_url']??'';if(!($result['status']??false)||($result['data']['reference']??'')!==$s['reference']||parse_url($url,PHP_URL_SCHEME)!=='https'||parse_url($url,PHP_URL_HOST)!=='checkout.paystack.com')throw new InvalidArgumentException('Payment initialization was not confirmed. Retry the same reserved payment.');
    $GLOBALS['pdo']->prepare("UPDATE picking_shortages SET authorization_url=? WHERE id=? AND state='reserved' AND reference=?")->execute([$url,$s['id'],$s['reference']]);return $url;
}
