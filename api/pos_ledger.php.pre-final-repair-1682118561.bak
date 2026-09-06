<?php
require_once __DIR__ . '/../app/db.php';
require_once __DIR__ . '/../app/security.php';
header('Content-Type: application/json');

try {
    $cashierId = authenticate($pdo);
    $role = getUserRole($cashierId, $pdo);
    if (!in_array($role, ['super','store_manager'], true)) throw new Exception('Forbidden');
    $pdo->exec("CREATE TABLE IF NOT EXISTS pos_ledger (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      cashier_id INT NOT NULL, shift_id BIGINT NULL, order_id BIGINT NULL,
      transaction_type ENUM('sale','refund','void','cash_in','cash_out') NOT NULL,
      payment_method VARCHAR(40) NULL, amount DECIMAL(12,2) NOT NULL DEFAULT 0,
      reference_key VARCHAR(120) NULL, note VARCHAR(500) NULL, metadata JSON NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_pos_ledger_reference (reference_key),
      INDEX idx_pos_ledger_shift (shift_id, created_at), INDEX idx_pos_ledger_order (order_id, created_at)
    )");
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') { http_response_code(405); throw new Exception('Method not allowed'); }
    $data=json_decode(file_get_contents('php://input'),true) ?: [];
    if (($data['action'] ?? '') !== 'cash_movement') throw new Exception('Unknown action');
    $shiftId=(int)($data['shift_id'] ?? 0); $amount=(float)($data['amount'] ?? 0);
    $type=$data['movement_type'] ?? 'in'; $reason=trim((string)($data['reason'] ?? ''));
    if (!$shiftId || $amount <= 0 || !in_array($type,['in','out'],true)) throw new Exception('Invalid cash movement');
    $q=$pdo->prepare("SELECT id FROM pos_shifts WHERE id=? AND cashier_id=? AND status='open' LIMIT 1"); $q->execute([$shiftId,$cashierId]);
    if (!$q->fetchColumn()) throw new Exception('Open cash session required');
    $ref='cash-'.$cashierId.'-'.bin2hex(random_bytes(10));
    $stmt=$pdo->prepare("INSERT INTO pos_ledger (cashier_id,shift_id,transaction_type,payment_method,amount,reference_key,note) VALUES (?,?,?, 'cash',?,?,?)");
    $stmt->execute([$cashierId,$shiftId,$type==='in'?'cash_in':'cash_out',$amount,$ref,$reason ?: null]);
    echo json_encode(['success'=>true,'id'=>$pdo->lastInsertId()]);
} catch(Throwable $e) {
    http_response_code($e->getMessage()==='Forbidden'?403:400);
    echo json_encode(['success'=>false,'message'=>$e->getMessage()]);
}
