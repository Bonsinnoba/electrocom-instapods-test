<?php
require_once __DIR__.'/../app/db.php';
require_once __DIR__.'/../app/security.php';
require_once __DIR__.'/../app/inventory_utils.php';
header('Content-Type: application/json');
requireRole(['super','store_manager','marketing'],$pdo);
if($_SERVER['REQUEST_METHOD']!=='GET')sendResponse(false,'Method not allowed',null,405);
try {
    $products=$pdo->query('SELECT * FROM products ORDER BY created_at DESC,id DESC')->fetchAll(PDO::FETCH_ASSOC);
    $ids=array_column($products,'id');$variants=[];
    if($ids){$marks=implode(',',array_fill(0,count($ids),'?'));$st=$pdo->prepare("SELECT * FROM product_variants WHERE product_id IN ($marks)");$st->execute($ids);foreach($st->fetchAll(PDO::FETCH_ASSOC) as $v){$v['attributes']=json_decode($v['attributes']??'{}')?:(object)[];$variants[$v['product_id']][]=$v;}}
    foreach($products as &$p){$p['physical_stock']=(int)$p['stock_quantity'];$p['available_stock']=getAvailableStock($p['id'],$pdo);$p['reserved_stock']=max(0,$p['physical_stock']-$p['available_stock']);$p['version']=(int)($p['version']??0);foreach(['colors','specs','included','gallery'] as $key)$p[$key]=json_decode($p[$key]??'[]',true)?:[];$p['variants']=$variants[$p['id']]??[];}
    sendResponse(true,'Catalog loaded',$products);
}catch(Throwable $e){error_log('Catalog read failed: '.$e->getMessage());sendResponse(false,'Unable to load catalog. Please retry.',null,500);}
