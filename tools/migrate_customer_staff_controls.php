<?php
require_once __DIR__.'/../app/http.php'; requireCli();
if(!in_array('--apply',$argv,true)){fwrite(STDERR,"Use --apply.\n");exit(1);}
require_once __DIR__.'/../app/db.php';
$pdo->exec(file_get_contents(__DIR__.'/customer_staff_controls.sql'));
$pinColumns=$pdo->query('SHOW COLUMNS FROM admin_pin_sessions')->fetchAll(PDO::FETCH_COLUMN);if(!in_array('idle_seconds',$pinColumns,true))$pdo->exec('ALTER TABLE admin_pin_sessions ADD COLUMN idle_seconds INT NOT NULL DEFAULT 1800');
$columns=$pdo->query('SHOW COLUMNS FROM picking_shortages')->fetchAll(PDO::FETCH_COLUMN);
if(!in_array('refund_cents',$columns,true))$pdo->exec('ALTER TABLE picking_shortages ADD COLUMN refund_cents INT NULL');
$pdo->exec("UPDATE picking_shortages SET refund_cents=credit_cents WHERE refund_cents IS NULL AND state IN ('refund_requested','refunded')");
$pdo->exec('UPDATE picking_shortages SET refund_cents=0 WHERE refund_cents IS NULL');
require_once __DIR__.'/../app/handover.php';
$rows=$pdo->query("SELECT id,delivery_otp FROM orders WHERE delivery_otp IS NOT NULL AND delivery_otp<>''")->fetchAll(PDO::FETCH_ASSOC);
foreach($rows as $row){$pdo->beginTransaction();$q=$pdo->prepare('SELECT delivery_otp FROM orders WHERE id=? FOR UPDATE');$q->execute([$row['id']]);$code=$q->fetchColumn();if($code){$q=$pdo->prepare('SELECT order_id FROM order_handover_codes WHERE order_id=?');$q->execute([$row['id']]);if(!$q->fetchColumn())handoverStore($pdo,(int)$row['id'],(string)$code);$pdo->prepare('UPDATE orders SET delivery_otp=NULL WHERE id=?')->execute([$row['id']]);}$pdo->commit();}
echo "Customer outreach, handover and staff access schema ready. Legacy plaintext handover codes removed.\n";
