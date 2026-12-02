<?php
require_once dirname(__DIR__).'/app/http.php';
requireCli();
if(!in_array('--apply',$argv,true)){fwrite(STDERR,"Run with --apply to add the fulfilment completion timestamp.\n");exit(1);}
require_once dirname(__DIR__).'/app/db.php';
$columns=$pdo->query('SHOW COLUMNS FROM orders')->fetchAll(PDO::FETCH_COLUMN);
if(!in_array('delivered_at',$columns,true))$pdo->exec('ALTER TABLE orders ADD COLUMN delivered_at DATETIME NULL');
echo "Admin tools schema ready. Existing order data retained.\n";
