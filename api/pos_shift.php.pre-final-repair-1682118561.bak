<?php
require_once __DIR__ . '/../app/db.php';
require_once __DIR__ . '/../app/security.php';
header('Content-Type: application/json');

function ensure_pos_tables(PDO $pdo): void {
  $pdo->exec("CREATE TABLE IF NOT EXISTS pos_shifts (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, cashier_id INT NOT NULL, opened_at DATETIME NOT NULL,
    opening_cash DECIMAL(12,2) NOT NULL DEFAULT 0, closed_at DATETIME DEFAULT NULL,
    closing_cash DECIMAL(12,2) DEFAULT NULL, status ENUM('open','closed') NOT NULL DEFAULT 'open',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, INDEX idx_cashier_status(cashier_id,status), INDEX idx_opened_at(opened_at)
  )");
  $pdo->exec("CREATE TABLE IF NOT EXISTS pos_ledger (
    id BIGINT AUTO_INCREMENT PRIMARY KEY, cashier_id INT NOT NULL, shift_id BIGINT NULL, order_id BIGINT NULL,
    transaction_type ENUM('sale','refund','void','cash_in','cash_out') NOT NULL,
    payment_method VARCHAR(40) NULL, amount DECIMAL(12,2) NOT NULL DEFAULT 0,
    reference_key VARCHAR(120) NULL, note VARCHAR(500) NULL, metadata JSON NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, UNIQUE KEY uq_pos_ledger_reference(reference_key),
    INDEX idx_pos_ledger_shift(shift_id,created_at), INDEX idx_pos_ledger_order(order_id,created_at)
  )");
}
function normalized_shift($s) {
  if (!$s) return null;
  return ['id'=>(int)$s['id'],'cashierId'=>(int)$s['cashier_id'],'openedAt'=>$s['opened_at'],'openingCash'=>(float)$s['opening_cash'],
    'closedAt'=>$s['closed_at'],'closingCash'=>$s['closing_cash']===null?null:(float)$s['closing_cash'],'status'=>$s['status']];
}
try {
  $cashierId=authenticate($pdo); $role=getUserRole($cashierId,$pdo);
  if(!in_array($role,['super','store_manager'],true)) throw new Exception('Forbidden');
  ensure_pos_tables($pdo);
  $method=$_SERVER['REQUEST_METHOD'];
  if($method==='GET'){
    $q=$pdo->prepare("SELECT * FROM pos_shifts WHERE cashier_id=? ORDER BY id DESC LIMIT 1"); $q->execute([$cashierId]); $shift=$q->fetch(PDO::FETCH_ASSOC) ?: null;
    $summary=['cash_sales'=>0,'cash_sales_count'=>0,'momo_sales'=>0,'momo_sales_count'=>0,'card_sales'=>0,'card_sales_count'=>0,'total_sales'=>0,'sales_count'=>0,'cash_refunds'=>0,'cash_in'=>0,'cash_out'=>0,'expected_cash'=>0,'variance'=>null];
    if($shift){
      $q=$pdo->prepare("SELECT transaction_type,LOWER(COALESCE(payment_method,'')) method,COUNT(*) cnt,COALESCE(SUM(amount),0) total FROM pos_ledger WHERE cashier_id=? AND shift_id=? GROUP BY transaction_type,LOWER(COALESCE(payment_method,''))"); $q->execute([$cashierId,$shift['id']]);
      foreach($q->fetchAll(PDO::FETCH_ASSOC) as $r){$t=$r['transaction_type'];$m=$r['method'];$v=(float)$r['total'];$c=(int)$r['cnt'];
        if($t==='sale'){ $summary['total_sales']+=$v;$summary['sales_count']+=$c; if(str_contains($m,'cash')){$summary['cash_sales']+=$v;$summary['cash_sales_count']+=$c;} elseif(str_contains($m,'momo')||str_contains($m,'mobile')){$summary['momo_sales']+=$v;$summary['momo_sales_count']+=$c;} elseif(str_contains($m,'card')||str_contains($m,'paystack')){$summary['card_sales']+=$v;$summary['card_sales_count']+=$c;} }
        elseif($t==='refund' && str_contains($m,'cash')) $summary['cash_refunds'] += $v;
        elseif($t==='cash_in') $summary['cash_in'] += $v;
        elseif($t==='cash_out') $summary['cash_out'] += $v;
      }
      $summary['expected_cash']=(float)$shift['opening_cash']+$summary['cash_sales']-$summary['cash_refunds']+$summary['cash_in']-$summary['cash_out'];
      if($shift['closing_cash']!==null) $summary['variance']=(float)$shift['closing_cash']-$summary['expected_cash'];
    }
    echo json_encode(['success'=>true,'shift'=>normalized_shift($shift),'summary'=>$summary]); exit;
  }
  if($method!=='POST') throw new Exception('Method not allowed');
  $data=json_decode(file_get_contents('php://input'),true) ?: []; $action=$data['action']??'';
  if($action==='open'){
    $pdo->beginTransaction(); $q=$pdo->prepare("SELECT id FROM pos_shifts WHERE cashier_id=? AND status='open' LIMIT 1 FOR UPDATE");$q->execute([$cashierId]);
    if($q->fetchColumn()) throw new Exception('You already have an open shift.');
    $amt=max(0,(float)($data['opening_cash']??0));$q=$pdo->prepare("INSERT INTO pos_shifts(cashier_id,opened_at,opening_cash,status) VALUES(?,NOW(),?,'open')");$q->execute([$cashierId,$amt]);$id=$pdo->lastInsertId();$pdo->commit();echo json_encode(['success'=>true,'shift_id'=>(int)$id]);exit;
  }
  if($action==='close'){
    $pdo->beginTransaction();$q=$pdo->prepare("SELECT * FROM pos_shifts WHERE cashier_id=? AND status='open' ORDER BY id DESC LIMIT 1 FOR UPDATE");$q->execute([$cashierId]);$shift=$q->fetch(PDO::FETCH_ASSOC);if(!$shift)throw new Exception('No open shift.');
    $amt=max(0,(float)($data['closing_cash']??0));$q=$pdo->prepare("UPDATE pos_shifts SET closed_at=NOW(),closing_cash=?,status='closed' WHERE id=?");$q->execute([$amt,$shift['id']]);$pdo->commit();
    $expected=(float)$shift['opening_cash'];$q=$pdo->prepare("SELECT transaction_type,LOWER(COALESCE(payment_method,'')) method,COALESCE(SUM(amount),0) total FROM pos_ledger WHERE shift_id=? GROUP BY transaction_type,LOWER(COALESCE(payment_method,''))");$q->execute([$shift['id']]);
    foreach($q->fetchAll(PDO::FETCH_ASSOC) as $r){$v=(float)$r['total'];if($r['transaction_type']==='sale'&&str_contains($r['method'],'cash'))$expected+=$v;if($r['transaction_type']==='refund'&&str_contains($r['method'],'cash'))$expected-=$v;if($r['transaction_type']==='cash_in')$expected+=$v;if($r['transaction_type']==='cash_out')$expected-=$v;}
    echo json_encode(['success'=>true,'expected_cash'=>round($expected,2),'closing_cash'=>$amt,'variance'=>round($amt-$expected,2)]);exit;
  }
  throw new Exception('Unknown action');
}catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();http_response_code($e->getMessage()==='Forbidden'?403:400);echo json_encode(['success'=>false,'message'=>$e->getMessage()]);}
