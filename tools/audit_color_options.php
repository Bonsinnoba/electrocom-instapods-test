<?php
require_once dirname(__DIR__).'/app/http.php';requireCli();
require_once dirname(__DIR__).'/app/db.php';require_once dirname(__DIR__).'/app/product_colors.php';
$variants=[];foreach($pdo->query('SELECT product_id,attributes,stock_quantity FROM product_variants')->fetchAll(PDO::FETCH_ASSOC) as $v)$variants[$v['product_id']][]=$v;
$issues=[];
foreach($pdo->query('SELECT id,name,status,colors FROM products')->fetchAll(PDO::FETCH_ASSOC) as $product){
    try{$options=array_values(array_filter($variants[$product['id']]??[],fn($v)=>variantColor($v)!==null||(int)($v['stock_quantity']??0)>0));$colored=count(array_filter($options,fn($v)=>variantColor($v)!==null));
        if(($colored&&$colored<count($options))||(!$colored&&count(productColors($product['colors']))>1))$issues[]=['id'=>$product['id'],'name'=>$product['name'],'status'=>$product['status'],'reason'=>'Configure a color, price and stock on each variant.'];
    }catch(InvalidArgumentException $e){$issues[]=['id'=>$product['id'],'name'=>$product['name'],'status'=>$product['status'],'reason'=>$e->getMessage()];}
}
echo json_encode(['products_requiring_configuration'=>$issues,'count'=>count($issues),'mutations'=>0],JSON_PRETTY_PRINT|JSON_UNESCAPED_SLASHES)."\n";
