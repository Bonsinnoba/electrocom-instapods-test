<?php
// Run only against a disposable, loopback MySQL schema. No providers or live accounts.
$dsn=getenv('ELECTROCOM_SHORTAGE_QA_DSN');
if(!preg_match('/^mysql:host=127\.0\.0\.1;port=33317;dbname=electrocom_shortage_qa_[a-f0-9]+$/D',$dsn?:''))throw new RuntimeException('Disposable local database required.');
$pdo=new PDO($dsn,'root',null,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false]);
$pdo->exec(file_get_contents(__DIR__.'/fixtures/schema_mysql.sql'));
foreach([1,2]as$run)$pdo->exec(file_get_contents(__DIR__.'/../tools/shortage_schema.sql'));
$pdo->exec("CREATE TABLE order_returns(id INT PRIMARY KEY,order_id INT,status VARCHAR(30));");
require __DIR__.'/../app/security.php';require __DIR__.'/../app/picking_workflow.php';require __DIR__.'/../app/shortage_workflow.php';
function qa($condition,$label){if(!$condition)throw new RuntimeException($label);echo "PASS $label\n";}
$pdo->exec("UPDATE users SET email='buyer@example.invalid' WHERE id=1;INSERT INTO orders(id,user_id,status,total_amount,discount_amount) VALUES(11,1,'processing',224.40,20);INSERT INTO order_items(id,order_id,product_id,quantity,price_at_purchase) VALUES(11,11,1,2,100);INSERT INTO order_pricing_breakdowns VALUES(11,20000,2000,1440,3000);INSERT INTO product_variants(id,product_id,sku,attributes,price_modifier,stock_quantity) VALUES(51,1,'UPGRADE','{}',25,5);");
pickingLock($pdo);pickingEnqueue($pdo,11);shortageCreate($pdo,['order_id'=>11,'user_id'=>1],['id'=>11,'product_id'=>1,'name'=>'Synthetic sensor','variant_id'=>null],1,2);$s=$pdo->query('SELECT * FROM picking_shortages')->fetch(PDO::FETCH_ASSOC);qa((int)$s['credit_cents']===9720,'coupon and tax allocation excludes shipping');$options=shortageOptions($pdo,$s);qa(count($options)===1,'variant stock and product scope');$o=$options[0];
$original=json_decode($s['original_json'],true);$original['replacement_base_cents']=$o['base_cents'];$original['replacement_snapshot']=['sku'=>$o['sku'],'attributes'=>$o['attributes']];
$pdo->prepare("UPDATE picking_shortages SET state='reserved',original_json=?,replacement_variant_id=51,quote_cents=?,topup_cents=?,reference='ec-shortage-native',reserved_until=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 20 MINUTE),stock_held=1 WHERE id=?")->execute([json_encode($original),$o['replacement_cents'],$o['topup_cents'],$s['id']]);$pdo->exec('UPDATE product_variants SET stock_quantity=stock_quantity-1 WHERE id=51;UPDATE products SET stock_quantity=stock_quantity-1 WHERE id=1');$pdo->prepare("INSERT INTO picking_topups(reference,shortage_id,user_id,amount_cents,created_at) VALUES('ec-shortage-native',?,1,?,UTC_TIMESTAMP())")->execute([$s['id'],$o['topup_cents']]);$pdo->commit();
$payment=['status'=>'success','currency'=>'GHS','reference'=>'ec-shortage-native','amount'=>$o['topup_cents'],'customer'=>['email'=>'buyer@example.invalid'],'metadata'=>['shortage_id'=>$s['id'],'user_id'=>1]];
// A failed transaction must preserve both its payment state and original item quantities.
pickingLock($pdo);shortageVerifyPayment($pdo,'ec-shortage-native',$payment);$pdo->rollBack();qa((int)$pdo->query('SELECT quantity FROM order_items WHERE id=11')->fetchColumn()===2,'native rollback keeps original quantities');qa($pdo->query('SELECT status FROM picking_topups')->fetchColumn()==='pending','native rollback keeps payment unconsumed');
foreach([1,2]as$run){pickingLock($pdo);shortageVerifyPayment($pdo,'ec-shortage-native',$payment);$pdo->commit();}
qa((int)$pdo->query('SELECT COUNT(*) FROM order_items WHERE order_id=11')->fetchColumn()===2,'native payment replay adds one replacement');qa((int)$pdo->query('SELECT stock_quantity FROM product_variants WHERE id=51')->fetchColumn()===4,'native payment replay consumes stock once');qa(abs((float)$pdo->query('SELECT total_amount FROM orders WHERE id=11')->fetchColumn()-(224.4+$o['topup_cents']/100))<0.001,'native top-up total matches frozen quote');
qa($pdo->query('SELECT stage FROM picking_orders WHERE order_id=11')->fetchColumn()==='correction_wait','replacement requires picking and reinspection');
echo "Native MySQL shortage transaction checks passed.\n";
