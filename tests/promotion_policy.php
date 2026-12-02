<?php
require __DIR__.'/../app/promotion_settings.php';
$valid=validatePromotionSettings(['is_enabled'=>true,'promotion_items_limit'=>7,'flash_sale_enabled'=>false,'new_arrivals_enabled'=>true,'popular_enabled'=>true]);
if(count($valid)!==5||$valid['promotion_items_limit']!==7)throw new RuntimeException('Invalid active controls');
foreach([['include_promotion_items'=>0],['new_arrivals_days'=>90],['low_stock_enabled'=>1],['promotion_enabled'=>1],['flash_sale_title'=>'Other'],['promotion_items_limit'=>21],['popular_enabled'=>'wrong']] as $input){
    try{validatePromotionSettings($input);}catch(InvalidArgumentException $e){continue;}throw new RuntimeException('Retired or invalid control accepted');
}
$pdo=new PDO('sqlite::memory:');$pdo->exec('CREATE TABLE flash_sale_banner_settings (id INTEGER,is_enabled INTEGER,include_promotion_items INTEGER,new_arrivals_days INTEGER,low_stock_enabled INTEGER,promotion_enabled INTEGER)');
$pdo->exec('INSERT INTO flash_sale_banner_settings VALUES (1,0,0,90,1,1)');
$effective=homepagePromotionSettings($pdo);
if($effective['new_arrivals_days']!==7||$effective['low_stock_enabled']!==0||$effective['promotion_enabled']!==0||$effective['is_enabled']!=0)throw new RuntimeException('Promotion policy override failed');
echo "PASS five promotion controls; retired writes rejected; fixed window and disabled scarcity/generic slides enforced.\n";
