<?php
require_once __DIR__.'/../app/http.php';requireCli();
if(!in_array('--apply',$argv,true)){fwrite(STDERR,"Use --apply.\n");exit(1);}
require_once __DIR__.'/../app/db.php';
foreach(['products'=>['shipping_fee_cents'=>'INT NOT NULL DEFAULT 0'],'order_pricing_breakdowns'=>['base_shipping_cents'=>'INT NULL','item_shipping_cents'=>'INT NULL']] as $table=>$fields){
    $columns=$pdo->query('SHOW COLUMNS FROM '.$table)->fetchAll(PDO::FETCH_COLUMN);
    foreach($fields as $name=>$type)if(!in_array($name,$columns,true))$pdo->exec("ALTER TABLE $table ADD COLUMN $name $type");
}
echo "Item shipping schema ready. Existing catalog fees default to zero; historical order charges unchanged.\n";
