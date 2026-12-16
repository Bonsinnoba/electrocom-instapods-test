<?php
// Run only in a disposable QA database. Never writes live products or orders.
$db=getenv('DB_NAME');
if(PHP_SAPI!=='cli'||!preg_match('/^electrocom_shipping_qa_[a-f0-9]{8}$/D',(string)$db))throw new RuntimeException('Disposable shipping QA database required.');
require '/srv/electrocom/app/db.php';require_once '/srv/electrocom/app/security.php';
$pdo->exec("CREATE TABLE products(id INT PRIMARY KEY,status VARCHAR(20),price DECIMAL(10,2),discount_percent INT,sale_ends_at DATETIME NULL); CREATE TABLE product_variants(id INT PRIMARY KEY,product_id INT,sku VARCHAR(32),attributes TEXT,price_modifier DECIMAL(10,2),stock_quantity INT); CREATE TABLE order_pricing_breakdowns(order_id INT PRIMARY KEY,item_cents INT,discount_cents INT,tax_cents INT,shipping_cents INT); INSERT INTO products VALUES(1,'active',100,0,NULL),(2,'active',90,0,NULL); INSERT INTO order_pricing_breakdowns VALUES(1,10000,0,0,1250)");
$argv[]='--apply';require '/srv/electrocom/tools/migrate_item_shipping.php';require '/srv/electrocom/tools/migrate_item_shipping.php';
$check=function($ok){if(!$ok)throw new RuntimeException('MySQL shipping check failed.');};
$check((int)$pdo->query('SELECT SUM(shipping_fee_cents) FROM products')->fetchColumn()===0);
$check($pdo->query('SELECT base_shipping_cents FROM order_pricing_breakdowns')->fetchColumn()===null);
$check((int)$pdo->query('SELECT shipping_cents FROM order_pricing_breakdowns')->fetchColumn()===1250);
$pdo->prepare('UPDATE products SET shipping_fee_cents=? WHERE id=1')->execute([shippingFeeCents('2.50')]);
$subtotal=99999.0;$items=quoteItemShipping($pdo,[['id'=>1,'quantity'=>2,'shipping_fee_cents'=>0],['id'=>2,'quantity'=>1]],$subtotal);
$check($items===500&&$subtotal===290.0);$quote=shippingTotals(12.5,$items);$check($quote['fee']===17.5);
$pdo->beginTransaction();$pdo->prepare('UPDATE order_pricing_breakdowns SET base_shipping_cents=?,item_shipping_cents=?,shipping_cents=? WHERE order_id=1')->execute([1250,$items,1750]);$pdo->commit();
$pdo->exec('UPDATE products SET shipping_fee_cents=900 WHERE id=1');$check((int)$pdo->query('SELECT item_shipping_cents FROM order_pricing_breakdowns')->fetchColumn()===500);
echo "PASS native MySQL migration repeat, zero catalog defaults, historical charges, per-unit formula and frozen order breakdown. Disposable database only.\n";
