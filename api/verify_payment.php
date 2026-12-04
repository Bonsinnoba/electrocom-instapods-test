<?php
require_once __DIR__ . '/../app/db.php';
require_once __DIR__ . '/../app/security.php';
require_once __DIR__ . '/../app/payments.php';

header('Content-Type: application/json');

try {
    // 1. Authenticate User
    $userId = authenticate($pdo);

    // 2. Get Input Data
    $data = json_decode(file_get_contents("php://input"), true);

    if (!isset($data['reference'])) {
        sendResponse(false, 'Missing payment reference', null, 400);
    }

    $reference = sanitizeInput($data['reference']);
    $type = isset($data['type']) ? sanitizeInput($data['type']) : 'order_payment'; // 'order_payment'

    $payment = verifyPaystackTransaction($reference, $config);



    // A reservation already carries its own reference. Only a different order
    // consuming that reference is a conflict.
    $targetOrderId = (int)($data['order_id'] ?? 0);
    $stmt = $pdo->prepare("SELECT id FROM orders WHERE payment_reference = ? AND id <> ?");
    $stmt->execute([$reference, $targetOrderId]);
    if ($stmt->fetch()) {
        sendResponse(false, 'Transaction reference already used', null, 409);
    }

    // 5. Process Value
    $amountPaid = $payment['amount'] / 100;

    $pdo->beginTransaction();

    if ($type === 'order_payment') {
        // order_id is required — this endpoint completes a specific order,
        // and a specific order must be verified as belonging to the caller
        // and matching the amount actually paid before we touch it.
        if (!isset($data['order_id'])) {
            throw new Exception("order_id is required.");
        }

        $orderId = (int)$data['order_id'];

        // Lock and fetch the order to check ownership + amount before completing.
        $orderStmt = $pdo->prepare("SELECT id, user_id, total_amount, status, payment_reference FROM orders WHERE id = ? FOR UPDATE");
        $orderStmt->execute([$orderId]);
        $order = $orderStmt->fetch(PDO::FETCH_ASSOC);

        if (!$order) {
            throw new Exception("Order #{$orderId} not found.");
        }

        // Ownership check: a payment reference can only complete the order
        // belonging to the authenticated caller, never an arbitrary order_id.
        if ((int)$order['user_id'] !== (int)$userId) {
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'This order does not belong to you.']);
            $pdo->rollBack();
            exit;
        }

        if ($order['status'] === 'cancelled') {
            $pdo->rollBack();
            sendResponse(false, 'This order has been cancelled. Contact support about the payment.', null, 409);
        }

        // Amount check: the amount actually paid at the gateway must match
        // this order's total (within a small rounding tolerance), or a cheap
        // payment reference could be used to complete an unrelated, more
        // expensive order.
        $topup=$pdo->prepare("SELECT COALESCE(SUM(t.amount_cents),0) FROM picking_topups t JOIN picking_shortages s ON s.id=t.shortage_id WHERE s.order_id=? AND t.status='verified'");$topup->execute([$order['id']]);
        $expectedTotal = (float)$order['total_amount']-(int)$topup->fetchColumn()/100;
        if (abs($amountPaid - $expectedTotal) > 0.10) {
            http_response_code(400);
            echo json_encode([
                'success' => false,
                'message' => "Payment amount mismatch. Expected GHS {$expectedTotal}, paid GHS {$amountPaid}."
            ]);
            $pdo->rollBack();
            exit;
        }

        // The storefront pays the reference issued for this reservation.
        // Never reassign an unrelated transaction to another order.
        if ($order['payment_reference'] !== $reference) {
            $pdo->rollBack();
            sendResponse(false, 'Payment reference does not match this order.', null, 409);
        }

        require_once __DIR__ . '/../app/order_utils.php';
        completeOrder($orderId, $pdo);
        $message = "Order verification complete";
    } else {
        throw new Exception("Invalid transaction type.");
    }

    $pdo->commit();

    sendResponse(true, $message, [
        'amount' => $amountPaid,
        'reference' => $reference
    ]);
} catch (Exception $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    http_response_code($e instanceof InvalidArgumentException ? 400 : 500);
    echo json_encode(['success' => false, 'message' => 'Verification error: ' . $e->getMessage()]);
}


