<?php
require_once __DIR__ . '/../app/db.php';
require_once __DIR__ . '/../app/security.php';

header('Content-Type: application/json');

/**
 * POS Checkout Handler
 * High-speed endpoint for physical store sales.
 * Refactored for Single Warehouse (Branching removed).
 */

// 1. Authenticate Staff
try {
    $cashierId = authenticate($pdo);
    $stmt = $pdo->prepare("SELECT role, name FROM users WHERE id = ?");
    $stmt->execute([$cashierId]);
    $cashier = $stmt->fetch(PDO::FETCH_ASSOC);

    if (!$cashier || !in_array($cashier['role'], ['super', 'store_manager'])) {
        http_response_code(403);
        echo json_encode(['success' => false, 'message' => 'Forbidden: Only authorized staff can perform POS sales.']);
        exit;
    }
} catch (Exception $e) {
    http_response_code(401);
    echo json_encode(['success' => false, 'message' => 'Unauthorized: ' . $e->getMessage()]);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'message' => 'Method Not Allowed']);
    exit;
}

// POS v9 financial safeguards. These are idempotent so deployment does not require
// the migration runner to have executed before the endpoint can protect a sale.
$pdo->exec("CREATE TABLE IF NOT EXISTS pos_ledger (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  cashier_id INT NOT NULL,
  shift_id BIGINT NULL,
  order_id BIGINT NULL,
  transaction_type ENUM('sale','refund','void','cash_in','cash_out') NOT NULL,
  payment_method VARCHAR(40) NULL,
  amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  reference_key VARCHAR(120) NULL,
  note VARCHAR(500) NULL,
  metadata JSON NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_pos_ledger_reference (reference_key),
  INDEX idx_pos_ledger_shift (shift_id, created_at),
  INDEX idx_pos_ledger_order (order_id, created_at),
  INDEX idx_pos_ledger_cashier (cashier_id, created_at)
)");

$rawData = file_get_contents('php://input');
$data = json_decode($rawData, true);

if (!$data || empty($data['items'])) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => 'Invalid transaction data.']);
    exit;
}

$items = $data['items'];
usort($items, function($a, $b) { return (int)($a['id'] ?? 0) <=> (int)($b['id'] ?? 0); });
$clientTotal = max(0, (float)($data['total_amount'] ?? 0));
$discountAmount = max(0, (float)($data['discount_amount'] ?? 0));
$paymentMethod = sanitizeInput($data['payment_method'] ?? 'cash');
$customerEmail = sanitizeInput($data['customer_email'] ?? '');
$customerId = !empty($data['customer_id']) ? (int)$data['customer_id'] : null;
$shiftId = !empty($data['shift_id']) ? (int)$data['shift_id'] : null;
$notes = sanitizeInput($data['notes'] ?? '');
$idempotencyKey = sanitizeInput($data['idempotency_key'] ?? '');
if (!$idempotencyKey) { $idempotencyKey = 'pos-' . bin2hex(random_bytes(16)); }

try {
    $pdo->beginTransaction();

    // Idempotency: if this client retries after a lost response, return the original order.
    $existing = $pdo->prepare("SELECT order_id, amount FROM pos_ledger WHERE reference_key = ? AND transaction_type = 'sale' LIMIT 1");
    $existing->execute([$idempotencyKey]);
    if ($existingRow = $existing->fetch(PDO::FETCH_ASSOC)) {
        $pdo->commit();
        echo json_encode(['success'=>true,'message'=>'Sale already recorded','order_id'=>(int)$existingRow['order_id'],'idempotent'=>true]);
        exit;
    }

    // 2. Identify/Link Customer
    if (!$customerId && $customerEmail) {
        $stmt = $pdo->prepare("SELECT id FROM users WHERE email = ?");
        $stmt->execute([$customerEmail]);
        $customerId = $stmt->fetchColumn() ?: null;
    }

    // 3. Validate active shift when supplied.
    if ($shiftId) {
        $q = $pdo->prepare("SELECT id FROM pos_shifts WHERE id = ? AND cashier_id = ? AND status = 'open' LIMIT 1");
        $q->execute([$shiftId, $cashierId]);
        if (!$q->fetchColumn()) throw new Exception('The selected cash session is no longer open. Refresh POS and reopen the session.');
    }

    // 4. Calculate an authoritative subtotal from current product prices before creating the order.
    $serverSubtotal = 0.0;
    foreach ($items as $item) {
        $pId = (int)($item['id'] ?? 0); $qty = (int)($item['quantity'] ?? 0);
        if ($pId <= 0 || $qty <= 0) throw new Exception('Invalid product line.');
        $ps = $pdo->prepare("SELECT price, discount_percent, sale_ends_at FROM products WHERE id = ? FOR UPDATE");
        $ps->execute([$pId]); $pd = $ps->fetch(PDO::FETCH_ASSOC);
        if (!$pd) throw new Exception("Product ID {$pId} not found.");
        require_once __DIR__ . '/../app/order_utils.php';
        $effective = function_exists('getEffectivePrice') ? getEffectivePrice($pd) : (float)$pd['price'];
        $serverSubtotal += $effective * $qty;
    }
    $discountAmount = min($serverSubtotal, $discountAmount);
    $totalAmount = max(0, round($serverSubtotal - $discountAmount, 2));
    if (abs($clientTotal - $totalAmount) > 0.02) throw new Exception('Cart total changed. Please refresh the sale and try again.');

    // 5. Create POS Order
    require_once __DIR__ . '/../app/order_utils.php';
    ensure_delivered_at_column($pdo);
    $stmt = $pdo->prepare("
        INSERT INTO orders (
            user_id, total_amount, status, payment_method, 
            order_type, cashier_id, customer_email, delivered_at
        ) VALUES (?, ?, 'delivered', ?, 'pos', ?, ?, NOW())
    ");
    $stmt->execute([$customerId, $totalAmount, $paymentMethod, $cashierId, $customerEmail]);
    $orderId = $pdo->lastInsertId();

    // 4. Process Items & Deduct Stock
    require_once __DIR__ . '/../app/inventory_utils.php';
    $insertItem = $pdo->prepare("INSERT INTO order_items (order_id, product_id, quantity, price_at_purchase) VALUES (?, ?, ?, ?)");
    $updateStock = $pdo->prepare("UPDATE products SET stock_quantity = stock_quantity - ? WHERE id = ?");

    foreach ($items as $item) {
        $pId = (int)$item['id'];
        $qty = (int)$item['quantity'];

        // Lock row
        $lockStmt = $pdo->prepare("SELECT name, stock_quantity FROM products WHERE id = ? FOR UPDATE");
        $lockStmt->execute([$pId]);
        $prod = $lockStmt->fetch(PDO::FETCH_ASSOC);

        if (!$prod) throw new Exception("Product ID {$pId} not found.");

        // Check availability
        $available = getAvailableStock($pId, $pdo);
        if ($available < $qty) {
            throw new Exception("Insufficient stock for '{$prod['name']}'. Requested: {$qty}, Available: {$available}.");
        }

        // Price logic
        $priceStmt = $pdo->prepare("SELECT price, discount_percent, sale_ends_at FROM products WHERE id = ?");
        $priceStmt->execute([$pId]);
        $priceData = $priceStmt->fetch(PDO::FETCH_ASSOC);

        require_once __DIR__ . '/../app/order_utils.php'; 
        $price = function_exists('getEffectivePrice') ? getEffectivePrice($priceData) : (float)$priceData['price'];

        $insertItem->execute([$orderId, $pId, $qty, $price]);
        $updateStock->execute([$qty, $pId]);

        // Low stock alerts
        if (($prod['stock_quantity'] - $qty) <= 10) {
            $notifTitle = "Low Stock: " . $prod['name'];
            $notifMsg = "Physical sale (ORD-{$orderId}) reduced stock to " . ($prod['stock_quantity'] - $qty);
            $pdo->prepare("INSERT INTO notifications (user_id, title, message, type) SELECT id, ?, ?, 'system' FROM users WHERE role IN ('store_manager', 'super')")
                ->execute([$notifTitle, $notifMsg]);
        }
    }

    // 5. Loyalty Points
    if ($customerId) {
        $points = floor($totalAmount / 10);
        if ($points > 0) {
            // Lock user row to prevent race conditions with concurrent point updates
            $lockStmt = $pdo->prepare("SELECT loyalty_points FROM users WHERE id = ? FOR UPDATE");
            $lockStmt->execute([$customerId]);
            
            $pdo->prepare("UPDATE users SET loyalty_points = loyalty_points + ? WHERE id = ?")->execute([$points, $customerId]);
        }
    }

    $ledger = $pdo->prepare("INSERT INTO pos_ledger (cashier_id, shift_id, order_id, transaction_type, payment_method, amount, reference_key, note, metadata) VALUES (?, ?, ?, 'sale', ?, ?, ?, ?, ?)");
    $ledger->execute([$cashierId, $shiftId, $orderId, $paymentMethod, $totalAmount, $idempotencyKey, $notes ?: null, json_encode(['subtotal'=>$serverSubtotal,'discount'=>$discountAmount,'customer_id'=>$customerId,'cash_received'=>$data['cash_received'] ?? null])]);

    $pdo->commit();
    logger('ok', 'POS', "Physical sale completed: ORD-{$orderId} by {$cashier['name']}");

    echo json_encode([
        'success' => true,
        'message' => 'Sale completed successfully',
        'order_id' => $orderId
    ]);

} catch (Exception $e) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Transaction failed. ' . $e->getMessage()]);
}
