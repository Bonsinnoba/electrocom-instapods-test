<?php
require_once "/srv/electrocom/app/db.php";
require_once "/srv/electrocom/app/admin_finance_tools.php";
$name = (string) $pdo->query("SELECT DATABASE()")->fetchColumn();
if (!preg_match('/^electrocom_returns_qa_[a-f0-9]{10}$/D', $name)) {
    throw new RuntimeException("Disposable return QA database required");
}
$pdo->exec(
    "CREATE TABLE products(id INT PRIMARY KEY,name VARCHAR(100),product_code VARCHAR(100),stock_quantity INT,version INT DEFAULT 0);CREATE TABLE product_variants(id INT PRIMARY KEY,product_id INT,stock_quantity INT,sku VARCHAR(100),attributes TEXT);CREATE TABLE orders(id INT PRIMARY KEY,total_amount DECIMAL(10,2));CREATE TABLE order_items(id INT PRIMARY KEY,order_id INT,product_id INT,quantity INT,price_at_purchase DECIMAL(10,2),variant_id INT,variant_sku VARCHAR(100),selected_attributes TEXT,selected_color VARCHAR(80));CREATE TABLE order_returns(id INT PRIMARY KEY,order_id INT,product_id INT,order_item_id INT NULL,quantity INT,status VARCHAR(30),restock INT DEFAULT 0);CREATE TABLE refunds(id INT PRIMARY KEY,order_id INT,amount DECIMAL(10,2),status VARCHAR(30));INSERT INTO products VALUES(1,'Synthetic sensor','QA-SENSOR',8,0);INSERT INTO product_variants VALUES(501,1,1,'QA-PRO','{}'),(502,1,1,'QA-LITE','{}');INSERT INTO orders VALUES(10,180);INSERT INTO order_items VALUES(101,10,1,1,120,501,'QA-PRO','{}',NULL),(102,10,1,1,80,502,'QA-LITE','{}',NULL);INSERT INTO order_returns VALUES(7,10,1,101,1,'pending',0)",
);
$child = <<<'CHILD'
require '/srv/electrocom/app/db.php';require '/srv/electrocom/app/admin_finance_tools.php';
try{$pdo->beginTransaction();$pdo->query('SELECT id FROM orders WHERE id=10 FOR UPDATE')->fetch();$r=$pdo->query('SELECT * FROM order_returns WHERE id=7 FOR UPDATE')->fetch();if($r['status']!=='pending'){$pdo->rollBack();echo 'already';exit;}$line=adminSelectReturnLines($pdo,10,[['order_item_id'=>101,'quantity'=>1]],7)[0];adminRestockReturnLine($pdo,$line);$pdo->exec("UPDATE order_returns SET status='processed',restock=1 WHERE id=7");$pdo->commit();echo 'processed';}catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();fwrite(STDERR,$e->getMessage());exit(1);}
CHILD;
$jobs = [];
for ($i = 0; $i < 2; $i++) {
    $pipes = [];
    $process = proc_open(
        [PHP_BINARY, "-r", $child],
        [
            0 => ["file", "/dev/null", "r"],
            1 => ["pipe", "w"],
            2 => ["pipe", "w"],
        ],
        $pipes,
    );
    $jobs[] = [$process, $pipes];
}
$out = [];
foreach ($jobs as [$process, $pipes]) {
    $out[] = stream_get_contents($pipes[1]);
    $err = stream_get_contents($pipes[2]);
    fclose($pipes[1]);
    fclose($pipes[2]);
    if (proc_close($process) !== 0) {
        throw new RuntimeException("Concurrent inspection failed: " . $err);
    }
}
sort($out);
if ($out !== ["already", "processed"]) {
    throw new RuntimeException("Return was not resolved once");
}
if (
    (int) $pdo
        ->query("SELECT stock_quantity FROM products WHERE id=1")
        ->fetchColumn() !== 9
) {
    throw new RuntimeException("Parent stock changed more than once");
}
if (
    $pdo
        ->query("SELECT stock_quantity FROM product_variants ORDER BY id")
        ->fetchAll(PDO::FETCH_COLUMN) != [2, 1]
) {
    throw new RuntimeException("Wrong variant restocked");
}
$quote = adminRefundQuote($pdo, ["id" => 10, "total_amount" => 180]);
if (abs($quote["confirmed_return_value"] - 108) > 0.001) {
    throw new RuntimeException("Variant refund price not preserved");
}
try {
    adminSelectReturnLines($pdo, 10, [
        ["order_item_id" => 101, "quantity" => 1],
    ]);
    throw new RuntimeException("Over-return allowed");
} catch (InvalidArgumentException $expected) {
}
echo "PASS native concurrent return inspection: one resolution, one restock, correct variant, exact refund value, over-return rejected.\n";
