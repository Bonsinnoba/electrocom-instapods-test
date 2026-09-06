<?php
require_once __DIR__ . '/../app/db.php';
require_once __DIR__ . '/../app/security.php';
require_once __DIR__ . '/../app/inventory_utils.php';
header('Content-Type: application/json');
try {
  $cashierId=authenticate($pdo); $role=getUserRole($cashierId,$pdo);
  if(!in_array($role,['super','store_manager'],true)) throw new Exception('Forbidden');
  if($_SERVER['REQUEST_METHOD']!=='POST') throw new Exception('Method not allowed');
  $data=json_decode(file_get_contents('php://input'),true) ?: [];
  $orderId=(int)preg_replace('/\D+/','',(string)($data['order_id']??''));
  if(!$orderId) throw new Exception('Order ID required');
  $pdo->exec("CREATE TABLE IF NOT EXISTS pos_ledger (id BIGINT AUTO_INCREMENT PRIMARY KEY,cashier_id INT NOT NULL,shift_id BIGINT NULL,order_id BIGINT NULL,transaction_type ENUM('sale','refund','void','cash_in','cash_out') NOT NULL,payment_method VARCHAR(40) NULL,amount DECIMAL(12,2) NOT NULL DEFAULT 0,reference_key VARCHAR(120) NULL,note VARCHAR(500) NULL,metadata JSON NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,UNIQUE KEY uq_pos_ledger_reference(reference_key),INDEX idx_pos_ledger_shift(shift_id,created_at),INDEX idx_pos_ledger_order(order_id,created_at))");
  $pdo->beginTransaction();
  $q=$pdo->prepare("SELECT * FROM orders WHERE id=? AND order_type='pos' FOR UPDATE"); $q->execute([$orderId]); $order=$q->fetch(PDO::FETCH_ASSOC);
  if(!$order) throw new Exception('POS sale not found');
  if(($order['status']??'')==='cancelled') throw new Exception('Sale is already voided');
  $r=$pdo->prepare("SELECT COUNT(*) FROM pos_ledger WHERE order_id=? AND transaction_type='refund'"); $r->execute([$orderId]); if((int)$r->fetchColumn()>0) throw new Exception('Sale has a refund and cannot be voided');
  $items=$pdo->prepare("SELECT product_id,quantity FROM order_items WHERE order_id=?"); $items->execute([$orderId]);
  foreach($items->fetchAll(PDO::FETCH_ASSOC) as $it){ $p=$pdo->prepare("UPDATE products SET stock_quantity=stock_quantity+? WHERE id=?"); $p->execute([(int)$it['quantity'],(int)$it['product_id']]); }
  $u=$pdo->prepare("UPDATE orders SET status='cancelled' WHERE id=?"); $u->execute([$orderId]);
  $ref='void-'.$orderId.'-'.bin2hex(random_bytes(8));
  $l=$pdo->prepare("INSERT INTO pos_ledger(cashier_id,shift_id,order_id,transaction_type,payment_method,amount,reference_key,note) VALUES(?,NULL,?,'void',?,?,?,?)");
  $l->execute([$cashierId,$orderId,$order['payment_method']??null,(float)$order['total_amount'],$ref,'POS void']);
  $pdo->commit(); echo json_encode(['success'=>true,'order_id'=>$orderId]);
}catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();http_response_code($e->getMessage()==='Forbidden'?403:400);echo json_encode(['success'=>false,'message'=>$e->getMessage()]);}
