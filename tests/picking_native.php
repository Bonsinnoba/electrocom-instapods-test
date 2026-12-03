<?php
require_once '/srv/electrocom/app/db.php';require_once '/srv/electrocom/app/picking_workflow.php';
if(!str_starts_with((string)$pdo->query('SELECT DATABASE()')->fetchColumn(),'electrocom_picker_qa_'))throw new RuntimeException('Disposable QA database required.');
$pdo->exec("CREATE TABLE users(id INT PRIMARY KEY,name VARCHAR(255),email VARCHAR(255),role VARCHAR(30),status VARCHAR(30),password_hash VARCHAR(255));
CREATE TABLE orders(id INT PRIMARY KEY,user_id INT,status VARCHAR(30),total_amount DECIMAL(10,2),created_at DATETIME,delivery_method VARCHAR(30) DEFAULT 'pickup');
CREATE TABLE products(id INT PRIMARY KEY,name VARCHAR(255),price DECIMAL(10,2),stock_quantity INT,status VARCHAR(30),product_code VARCHAR(100),aisle VARCHAR(100),rack VARCHAR(100),bin VARCHAR(100));
CREATE TABLE order_items(id INT AUTO_INCREMENT PRIMARY KEY,order_id INT,product_id INT,quantity INT,price_at_purchase DECIMAL(10,2));
CREATE TABLE order_returns(id INT PRIMARY KEY,order_id INT,product_id INT,quantity INT,source_report_id INT,restock INT,status VARCHAR(30));
CREATE TABLE order_missing_items(id INT PRIMARY KEY,order_id INT,status VARCHAR(30));
CREATE TABLE notifications(id INT AUTO_INCREMENT PRIMARY KEY,user_id INT,title VARCHAR(255),message TEXT,type VARCHAR(30));");
foreach(explode(';',file_get_contents('/srv/electrocom/tools/picking_schema.sql')) as $sql)if(trim($sql)!=='')$pdo->exec($sql);
$pdo->exec("INSERT INTO users(id,name,email,role,status,password_hash) VALUES(1,'QA customer','qa-customer@example.invalid','customer','Active','disabled'),(6,'QA picker','qa-picker@example.invalid','picker','Active','disabled'),(7,'QA second','qa-second@example.invalid','picker','Active','disabled')");
$pdo->exec("INSERT INTO products(id,name,price,stock_quantity,status) VALUES(1,'Synthetic component',10,100,'active')");
$pdo->exec("INSERT INTO orders(id,user_id,status,total_amount,created_at) VALUES(11,1,'processing',20,'2026-12-01 09:00:00'),(12,1,'processing',10,'2026-12-01 10:00:00'),(13,1,'processing',10,'2026-12-01 11:00:00')");
$pdo->exec('INSERT INTO order_items(order_id,product_id,quantity,price_at_purchase) VALUES(11,1,2,10),(12,1,1,10),(13,1,1,10)');
$pdo->exec('INSERT INTO picker_shifts(user_id,opened_at,available_since) VALUES(6,UTC_TIMESTAMP(),UTC_TIMESTAMP()),(7,UTC_TIMESTAMP(),UTC_TIMESTAMP())');
pickingLock($pdo);pickingScheduleLocked($pdo);$pdo->commit();
function qaAssert(bool $condition,string $label):void{if(!$condition)throw new RuntimeException($label);echo 'PASS '.$label."\n";}
qaAssert((int)$pdo->query("SELECT COUNT(*) FROM picking_orders WHERE stage='offered'")->fetchColumn()===2,'native queue fills idle pickers once');
qaAssert((int)$pdo->query("SELECT COUNT(*) FROM picking_orders WHERE stage='queued'")->fetchColumn()===1,'native queue retains excess work');
$pdo->exec("UPDATE picking_orders SET ack_deadline='2020-01-01' WHERE order_id=11");pickingLock($pdo);pickingScheduleLocked($pdo);$pdo->commit();
qaAssert((int)$pdo->query('SELECT missed_streak FROM picker_shifts WHERE user_id=6')->fetchColumn()===1,'native timeout records missed assignment');
qaAssert(count(pickingLines($pdo,11))===1,'native expected line projection');
qaAssert(pickingQuality($pdo,6)['sample']===0,'native neutral quality baseline');
echo "Native MySQL helper checks passed in disposable database only.\n";

$child= <<<'CHILD'
require '/srv/electrocom/app/db.php';require '/srv/electrocom/app/picking_workflow.php';pickingLock($pdo);pickingScheduleLocked($pdo);$pdo->commit();echo 'worker-finished';
CHILD;
pickingLock($pdo);$process=proc_open(['php','-r',$child],[0=>['pipe','r'],1=>['pipe','w'],2=>['pipe','w']],$pipes);fclose($pipes[0]);usleep(250000);qaAssert(proc_get_status($process)['running'],'concurrent native worker waits for queue row lock');pickingScheduleLocked($pdo);$pdo->commit();$output=stream_get_contents($pipes[1]);$error=stream_get_contents($pipes[2]);fclose($pipes[1]);fclose($pipes[2]);proc_close($process);qaAssert($output==='worker-finished','concurrent native worker completes after release: '.$error);qaAssert((int)$pdo->query("SELECT MAX(c) FROM (SELECT COUNT(*) c FROM picking_orders WHERE stage IN ('offered','picking') GROUP BY picker_id) x")->fetchColumn()<=1,'concurrent native workers preserve one active task');
