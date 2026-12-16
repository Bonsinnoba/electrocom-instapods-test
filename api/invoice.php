<?php
require_once __DIR__.'/../app/db.php';
require_once __DIR__.'/../app/security.php';
require_once __DIR__.'/../app/brand_settings.php';
require_once __DIR__.'/../app/commercial_document.php';
header('Cache-Control: no-store');
$userId=authenticate($pdo);$role=getUserRole($userId,$pdo);
$id=filter_var($_GET['order_id']??null,FILTER_VALIDATE_INT);
if(!$id||$id<1)sendResponse(false,'A valid order is required.',null,400);
try {
    $admin=in_array($role,['super','store_manager','accountant'],true);
    $q=$pdo->prepare("SELECT o.*,COALESCE(u.name,'Walk-in customer') customer_name,COALESCE(NULLIF(o.customer_email,''),u.email,'') customer_email,u.phone customer_phone FROM orders o LEFT JOIN users u ON u.id=o.user_id WHERE o.id=?".($admin?'':' AND o.user_id=?'));
    $q->execute($admin?[$id]:[$id,$userId]);$order=$q->fetch(PDO::FETCH_ASSOC);
    if(!$order)sendResponse(false,'Order not found.',null,404);
    $q=$pdo->prepare('SELECT oi.*,p.name product_name,p.product_code FROM order_items oi LEFT JOIN products p ON p.id=oi.product_id WHERE oi.order_id=? ORDER BY oi.id');$q->execute([$id]);$items=$q->fetchAll(PDO::FETCH_ASSOC);
    $lines=[];$subtotal=0;
    foreach($items as $item){$unit=(int)round((float)$item['price_at_purchase']*100);$subtotal+=$unit*(int)$item['quantity'];$lines[]=['description'=>($item['product_name']??'Product').(!empty($item['variant_sku'])?' - '.$item['variant_sku']:'').(!empty($item['selected_color'])?' / '.$item['selected_color']:''),'code'=>$item['product_code']??'','quantity'=>(int)$item['quantity'],'unit_cents'=>$unit];}
    $q=$pdo->prepare('SELECT * FROM order_pricing_breakdowns WHERE order_id=?');$q->execute([$id]);$pricing=$q->fetch(PDO::FETCH_ASSOC);
    $total=(int)round((float)$order['total_amount']*100);$totals=['Items subtotal'=>$subtotal];
    if($pricing){
        $totals['Discount']=-(int)$pricing['discount_cents'];$totals['Tax']=(int)$pricing['tax_cents'];
        if(isset($pricing['base_shipping_cents'],$pricing['item_shipping_cents'])){
            $totals[$order['delivery_method']==='pickup'?'Pickup-location base fee':'Base zone fee']=(int)$pricing['base_shipping_cents'];
            $totals['Item shipping fees']=(int)$pricing['item_shipping_cents'];
        }else $totals[$order['delivery_method']==='pickup'?'Pickup fee':'Delivery fee']=(int)$pricing['shipping_cents'];
        $difference=$total-array_sum($totals);if($difference)$totals['Recorded adjustments']=$difference;
    }
    elseif($total!==$subtotal)$totals['Other recorded order charges']=$total-$subtotal;
    $q=$pdo->prepare("SELECT COALESCE(SUM(amount),0) FROM refunds WHERE order_id=? AND status='processed'");$q->execute([$id]);$refund=(int)round((float)$q->fetchColumn()*100);
    $notes=$refund>0?'Processed refunds: GHS '.number_format($refund/100,2).'. Refunds are recorded separately from the original order total.':'';
    if($order['status']==='cancelled')$notes.="\nThis order was cancelled. This document is not proof of payment.";
    $simulated=$order['payment_method']==='simulation';
    header('Content-Type: text/html; charset=utf-8');
    echo renderCommercialDocument(['brand'=>eh_brand_invoice_block(),'title'=>$simulated?'Test order summary':'Invoice','number'=>'EC-ORD-'.str_pad((string)$id,6,'0',STR_PAD_LEFT),'status'=>ucfirst($order['status']),'recipient'=>$order['customer_name'],'address'=>$order['shipping_address']??'','email'=>$order['customer_email'],'phone'=>$order['customer_phone']??'','lines'=>$lines,'totals'=>$totals,'total_cents'=>$total,'simulated'=>$simulated,'notes'=>trim($notes),'facts'=>['Order'=>'#'.$id,'Ordered'=>gmdate('d M Y',strtotime($order['created_at'])),'Fulfilment'=>$order['delivery_method']==='pickup'?'Customer pickup':'Delivery','Payment method'=>$simulated?'Simulation - no charge':($order['payment_method']??'Not recorded')]]);
} catch(Throwable $e){error_log('Invoice rendering failed: '.$e->getMessage());sendResponse(false,'Unable to generate this document.',null,500);}
