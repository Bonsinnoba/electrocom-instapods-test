<?php
require __DIR__ . '/../app/cors_middleware.php';
require __DIR__ . '/../app/db.php';
require __DIR__ . '/../app/security.php';

require_once __DIR__ . '/../app/inventory_utils.php';
require_once __DIR__ . '/../app/order_utils.php';
require_once __DIR__ . '/../app/admin_tool_rules.php';



header('Content-Type: application/json');

// Authenticate User
try {
    $userId = authenticate();
    $role = getUserRole($userId, $pdo);
    $userName = getUserName($userId, $pdo);
} catch (Exception $e) {
    http_response_code(401);
    echo json_encode(['success' => false, 'message' => $e->getMessage()]);
    exit;
}

$method = $_SERVER['REQUEST_METHOD'];

// Granular Role Access
if ($method === 'GET') {
    // Audit access: Store Managers, Accountants, Super
    requireRole(['super','store_manager','accountant','picker'], $pdo);
} elseif ($method === 'POST') {
    // Fulfillment access: Store Managers and Pickers
    requireRole(['super', 'store_manager', 'picker'], $pdo);
}

if(!in_array($method,['GET','POST'],true))sendResponse(false,'Method not allowed',null,405);
lazyCancelOrders($pdo);

if ($method === 'GET') {
    try {
        $filterSql = "";
        $params = [];
        
        $search = mb_substr(trim($_GET['search'] ?? ''), 0, 100);
        if ($search !== '') {
            $searchStr = str_ireplace('ORD-', '', $search);
            if (is_numeric($searchStr)) {
                $filterSql = "WHERE o.id = ?";
                $params = [(int)$searchStr];
            } else {
                $filterSql = "WHERE u.name LIKE ? OR u.email LIKE ?";
                $s = "%$search%";
                $params = [$s, $s];
            }
        }
        
        $orderCols = $pdo->query("SHOW COLUMNS FROM orders")->fetchAll(PDO::FETCH_COLUMN);
        $hasDeliveryMethod = in_array('delivery_method', $orderCols, true);
        $deliverySelect = $hasDeliveryMethod ? "o.delivery_method" : "'pickup'";
        $channelSelect=in_array('order_type',$orderCols,true)?'o.order_type':"'online'";
        $emailSelect=in_array('customer_email',$orderCols,true)?"COALESCE(NULLIF(o.customer_email,''),u.email,'')":"COALESCE(u.email,'')";

        $stmt = $pdo->prepare("
            SELECT 
                o.id, 
                o.total_amount as amount, 
                o.status, 
                {$deliverySelect} as delivery_method,
                o.created_at as date,
                COALESCE(u.name,'Walk-in customer') as customer,
                {$channelSelect} as order_type,

                {$emailSelect} as email,
                u.region as user_region,
                o.shipping_address as address,
                CASE
                    WHEN {$deliverySelect} = 'pickup' THEN 'Pick Up'
                    ELSE 'Delivery'
                END as type
            FROM orders o
            LEFT JOIN users u ON o.user_id = u.id
            $filterSql
            ORDER BY o.created_at DESC
        ");
        $stmt->execute($params);
        $orders = $stmt->fetchAll();

        if (!empty($orders)) {
            $orderIds = array_column($orders, 'id');
            $placeholders = implode(',', array_fill(0, count($orderIds), '?'));
            
            $itemStmt = $pdo->prepare("
                SELECT
                    oi.order_id,
                    oi.product_id,
                    p.name,
                    p.product_code,
                    p.location,
                    p.aisle,
                    p.rack,
                    p.bin,
                    oi.quantity as ordered_qty,
                    oi.quantity - COALESCE((SELECT SUM(r.quantity) FROM order_returns r WHERE r.order_id=oi.order_id AND r.product_id=oi.product_id AND r.source_report_id IS NOT NULL AND r.restock=0 AND r.status IN ('processed','inspected')),0) as qty,
                    oi.price_at_purchase as price
                FROM order_items oi
                JOIN products p ON oi.product_id = p.id
                WHERE oi.order_id IN ($placeholders)
            ");
            $itemStmt->execute($orderIds);
            $allItems = $itemStmt->fetchAll(PDO::FETCH_GROUP | PDO::FETCH_ASSOC);

            // Open missing-item reports per order (self-heal in case the table doesn't exist yet)
            $missingStmt = $pdo->prepare("
                SELECT order_id, COUNT(*) as cnt FROM order_missing_items
                WHERE order_id IN ($placeholders) AND status = 'open'
                GROUP BY order_id
            ");
            $missingStmt->execute($orderIds);
            $missingCounts = [];
            foreach ($missingStmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
                $missingCounts[$row['order_id']] = (int)$row['cnt'];
            }

            // Most recent picker stage per order (received/picked/shipped), for the step indicator
            $stageStmt = $pdo->prepare("
                SELECT l1.order_id, l1.status_key
                FROM order_status_logs l1
                INNER JOIN (
                    SELECT order_id, MAX(id) as max_id FROM order_status_logs
                    WHERE order_id IN ($placeholders) AND status_key IN ('received', 'picked', 'shipped')
                    GROUP BY order_id
                ) l2 ON l1.order_id = l2.order_id AND l1.id = l2.max_id
            ");
            $stageStmt->execute($orderIds);
            $pickerStages = [];
            foreach ($stageStmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
                $pickerStages[$row['order_id']] = $row['status_key'];
            }

            foreach ($orders as &$order) {
                $order['items'] = $allItems[$order['id']] ?? [];
                $order['open_missing_items_count'] = $missingCounts[$order['id']] ?? 0;
                $order['picker_stage'] = $pickerStages[$order['id']] ?? null;
                $order['id'] = 'ORD-' . $order['id']; // Add prefix for display
            }
        }

        sendResponse(true, 'Orders fetched successfully', $orders);
    } catch (PDOException $e) {
        sendResponse(false, 'Database error: ' . $e->getMessage(), null, 500);
    }
} elseif ($method === 'POST') {
    $content = trim(file_get_contents("php://input"));
    $decoded = json_decode($content, true);
    $action = $decoded['action'] ?? '';

    if ($action === 'update_status') {
        requireRole(['super','store_manager'],$pdo);
        $id=(int)str_replace('ORD-','',(string)($decoded['id']??''));$target=strtolower((string)($decoded['status']??''));
        if(!$id||$target!=='cancelled')sendResponse(false,'Use the fulfilment workflow and customer code. Only unpaid orders can be cancelled here.',null,409);
        try{
            $pdo->beginTransaction();$st=$pdo->prepare('SELECT status FROM orders WHERE id=? FOR UPDATE');$st->execute([$id]);$current=$st->fetchColumn();
            if($current===false)throw new InvalidArgumentException('Order not found.');
            if(!in_array($current,['pending','cancelled'],true))throw new InvalidArgumentException('Paid orders must use the returns/refund workflow.');
            if($current==='pending'){$pdo->prepare("UPDATE orders SET status='cancelled' WHERE id=?")->execute([$id]);$pdo->prepare("INSERT INTO order_status_logs (order_id,status_key,message) VALUES (?,'cancelled','Unpaid order cancelled by staff')")->execute([$id]);}
            $pdo->commit();sendResponse(true,'Order cancelled.');
        }catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();sendResponse(false,$e instanceof InvalidArgumentException?$e->getMessage():'Unable to cancel order.',null,$e instanceof InvalidArgumentException?409:500);}
    } elseif ($action === 'picker_update') {
        if ($role !== 'picker' && $role !== 'super' && $role !== 'store_manager') {
            http_response_code(403);
            echo json_encode(['success' => false, 'error' => 'Forbidden']);
            exit;
        }

        $idStr = $decoded['id'] ?? null;
        $stage = strtolower(trim((string)($decoded['stage'] ?? '')));

        if (!$idStr || !$stage) {
            http_response_code(400);
            echo json_encode(['success' => false, 'error' => 'Order ID and stage are required']);
            exit;
        }

        $allowedStages = ['received', 'picked', 'dispatched'];
        if (!in_array($stage, $allowedStages, true)) {
            http_response_code(400);
            echo json_encode(['success' => false, 'error' => 'Invalid picker stage']);
            exit;
        }

        $id = str_replace('ORD-', '', $idStr);

        try {
            $pdo->beginTransaction();

            $currStmt = $pdo->prepare("SELECT status, user_id, delivery_method FROM orders WHERE id = ? FOR UPDATE");
            $currStmt->execute([$id]);
            $order = $currStmt->fetch(PDO::FETCH_ASSOC);

            if (!$order) {
                throw new Exception('Order not found');
            }

            $st=$pdo->prepare("SELECT status_key FROM order_status_logs WHERE order_id=? AND status_key IN ('received','picked','shipped') ORDER BY id DESC LIMIT 1");$st->execute([$id]);$currentStage=$st->fetchColumn()?:null;
            $st=$pdo->prepare("SELECT COUNT(*) FROM order_missing_items WHERE order_id=? AND status='open'");$st->execute([$id]);$openMissing=(int)$st->fetchColumn();
            try{$change=assertPickerTransition($order['status'],$currentStage,$stage,$openMissing);}catch(InvalidArgumentException $e){$pdo->rollBack();sendResponse(false,$e->getMessage(),null,409);}
            if(!$change){$pdo->rollBack();sendResponse(true,'Step already recorded.',['status'=>$order['status'],'stage'=>$stage]);}

            if($stage==='dispatched'){$st=$pdo->prepare("SELECT COALESCE(SUM(quantity),0) FROM order_items WHERE order_id=?");$st->execute([$id]);$total=(int)$st->fetchColumn();$st=$pdo->prepare("SELECT COALESCE(SUM(quantity),0) FROM order_returns WHERE order_id=? AND source_report_id IS NOT NULL AND restock=0 AND status IN ('processed','inspected')");$st->execute([$id]);if($total<=(int)$st->fetchColumn()){$pdo->rollBack();sendResponse(false,'No items remain to dispatch. Resolve this order as a cancellation.',null,409);}}
            $isPickupOrder = ($order['delivery_method'] ?? 'pickup') === 'pickup';

            $statusMap = [
                'received' => 'processing',
                'picked' => 'processing',
                'dispatched' => 'shipped'
            ];

            $logMessageMap = [
                'received' => "Order {$idStr} received by picker {$userName}.",
                'picked' => "Items for {$idStr} picked and packed by {$userName}.",
                'dispatched' => $isPickupOrder
                    ? "Order {$idStr} packed and ready for customer pickup, confirmed by {$userName}."
                    : "Order {$idStr} dispatched from store by {$userName}."
            ];

            $newStatus = $statusMap[$stage];
            if ($order['status'] !== $newStatus) {
                $upd = $pdo->prepare("UPDATE orders SET status = ? WHERE id = ?");
                $upd->execute([$newStatus, $id]);
            }

            $pdo->prepare("INSERT INTO order_status_logs (order_id, status_key, message) VALUES (?, ?, ?)")
                ->execute([$id, $stage === 'dispatched' ? 'shipped' : $stage, $logMessageMap[$stage]]);

            // dispatched still maps to the same underlying 'shipped' status for both
            // delivery methods (no schema change needed) - only the customer-facing
            // wording differs, since a pickup order isn't "on the way" anywhere.
            $userMsgMap = [
                'received' => "Your order {$idStr} has been received for picking.",
                'picked' => "Good news! Items for your order {$idStr} have been picked.",
                'dispatched' => $isPickupOrder
                    ? "Your order {$idStr} is packed and ready for pickup! We'll text/email you a code to bring in-store."
                    : "Your order {$idStr} has been dispatched and is on the way."
            ];

            $pdo->prepare("INSERT INTO notifications (user_id, title, message, type) VALUES (?, 'Order Update', ?, 'order')")
                ->execute([$order['user_id'], $userMsgMap[$stage]]);

            logger('info', 'PICKER', "Picker workflow update for {$idStr}: {$stage} by {$userName}");
            $pdo->commit();

            echo json_encode(['success' => true, 'status' => $newStatus, 'stage' => $stage]);
        } catch (Exception $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            http_response_code($e instanceof InvalidArgumentException?409:500);
            echo json_encode(['success' => false, 'error' => $e instanceof InvalidArgumentException?$e->getMessage():'Unable to update this order.']);
        }
    } elseif ($action === 'picker_report_missing') {
        if (!in_array($role, ['picker', 'super', 'store_manager'], true)) {
            http_response_code(403);
            echo json_encode(['success' => false, 'error' => 'Forbidden']);
            exit;
        }

        $idStr = $decoded['id'] ?? null;
        $items = $decoded['items'] ?? [];
        if (!$idStr || !is_array($items) || empty($items)) {
            http_response_code(400);
            echo json_encode(['success' => false, 'error' => 'Order ID and missing items are required']);
            exit;
        }

        $id = (int)str_replace('ORD-', '', (string)$idStr);
        if ($id <= 0) {
            http_response_code(400);
            echo json_encode(['success' => false, 'error' => 'Invalid order ID']);
            exit;
        }

        try {
            $pdo->beginTransaction();

            $orderStmt = $pdo->prepare("SELECT user_id, status FROM orders WHERE id = ? FOR UPDATE");
            $orderStmt->execute([$id]);
            $order = $orderStmt->fetch(PDO::FETCH_ASSOC);
            if (!$order) {
                throw new Exception('Order not found');
            }

            if($order['status']!=='processing')throw new InvalidArgumentException('Missing items can only be reported while picking a paid order.');
            $ins = $pdo->prepare("
                INSERT INTO order_missing_items (order_id, product_id, product_name, qty_missing, reason, reported_by)
                VALUES (?, ?, ?, ?, ?, ?)
            ");

            $reported = 0;
            $summaryParts = [];
            foreach ($items as $it) {
                $name = sanitizeInput($it['name'] ?? '');
                $reason = sanitizeInput($it['reason'] ?? '');
                $qty = max(1, (int)($it['qty'] ?? 1));
                $productId = isset($it['product_id']) ? (int)$it['product_id'] : null;
                if ($name === '') {
                    continue;
                }
                $qty=adminWholeNumber($it['qty']??null,'Missing quantity',1);
                $check=$pdo->prepare('SELECT oi.quantity,p.name FROM order_items oi JOIN products p ON p.id=oi.product_id WHERE oi.order_id=? AND oi.product_id=?');$check->execute([$id,$productId]);$line=$check->fetch(PDO::FETCH_ASSOC);
                $check=$pdo->prepare("SELECT COALESCE(SUM(qty_missing),0) FROM order_missing_items WHERE order_id=? AND product_id=? AND status='open'");$check->execute([$id,$productId]);$already=(int)$check->fetchColumn();
                if(!$line||$qty+$already>(int)$line['quantity']||trim($reason)==='')throw new InvalidArgumentException('Choose an ordered product, a valid quantity and a reason.');
                $name=$line['name'];
                $ins->execute([$id, $productId ?: null, $name, $qty, $reason ?: null, $userId]);
                $summaryParts[] = "{$name} (x{$qty})";
                $reported++;
            }

            if ($reported === 0) {
                throw new Exception('No valid missing items supplied');
            }

            $orderRef = 'ORD-' . $id;
            $summary = implode(', ', array_slice($summaryParts, 0, 5));
            if (count($summaryParts) > 5) {
                $summary .= ', ...';
            }
            $logMessage = "Picker {$userName} reported missing item(s) for {$orderRef}: {$summary}";
            $pdo->prepare("INSERT INTO order_status_logs (order_id, status_key, message) VALUES (?, 'processing', ?)")
                ->execute([$id, $logMessage]);

            // Notify privileged staff
            $staffStmt = $pdo->query("SELECT id FROM users WHERE role IN ('super', 'admin', 'store_manager') AND status = 'active'");
            $staffIds = $staffStmt->fetchAll(PDO::FETCH_COLUMN) ?: [];
            if (!empty($staffIds)) {
                $notif = $pdo->prepare("INSERT INTO notifications (user_id, title, message, type) VALUES (?, 'Missing Item Alert', ?, 'warning')");
                foreach ($staffIds as $sid) {
                    $notif->execute([(int)$sid, $logMessage]);
                }
            }

            // Notify customer that substitution/contact may follow
            $userMsg = "We're reviewing item availability for {$orderRef}. Our team may contact you with substitution options.";
            $pdo->prepare("INSERT INTO notifications (user_id, title, message, type) VALUES (?, 'Order Update', ?, 'order')")
                ->execute([(int)$order['user_id'], $userMsg]);

            logger('warn', 'PICKER', $logMessage);
            $pdo->commit();
            echo json_encode(['success' => true, 'reported' => $reported]);
        } catch (Exception $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            http_response_code($e instanceof InvalidArgumentException?409:500);
            echo json_encode(['success' => false, 'error' => $e instanceof InvalidArgumentException?$e->getMessage():'Unable to update this order.']);
        }
    } elseif ($action === 'resend_receipt') {
        if ($role === 'picker') {
            http_response_code(403);
            echo json_encode(['success' => false, 'error' => 'Picker role cannot resend receipts']);
            exit;
        }

        $idStr = $decoded['id'] ?? null;
        if (!$idStr) {
            http_response_code(400);
            echo json_encode(['success' => false, 'error' => 'Order ID is required']);
            exit;
        }
        $id = str_replace('ORD-', '', $idStr);

        try {
            $stmt = $pdo->prepare("
                SELECT o.*, u.email, u.name 
                FROM orders o 
                JOIN users u ON o.user_id = u.id 
                WHERE o.id = ?
            ");
            $stmt->execute([$id]);
            $order = $stmt->fetch();

            if (!$order) {
                http_response_code(404);
                echo json_encode(['success' => false, 'error' => 'Order not found']);
                exit;
            }

            $itemStmt = $pdo->prepare("SELECT p.name, oi.quantity as qty, oi.price_at_purchase as price FROM order_items oi JOIN products p ON oi.product_id = p.id WHERE oi.order_id = ?");
            $itemStmt->execute([$id]);
            $items = $itemStmt->fetchAll();

            require_once __DIR__ . '/../app/notifications.php';
            require_once __DIR__ . '/../app/brand_settings.php';
            $notifier = new NotificationService();
            $bn = eh_brand_site_name();

            $subject = "Receipt for Order #{$idStr}";
            $itemsList = "";
            foreach ($items as $item) {
                $itemsList .= "- {$item['name']} x {$item['qty']} (GHS " . number_format($item['price'], 2) . ")\n";
            }

            $msg = "Hello {$order['name']},\n\nHere is your receipt for order #{$idStr}.\n\nItems:\n{$itemsList}\nTotal: GHS " . number_format($order['total_amount'], 2) . "\n\nThank you for shopping with {$bn}!";

            $notifier->queueNotification('email', $order['email'], $msg, $subject);

            logger('info', 'ORDERS', "Receipt for order {$idStr} manually re-sent by {$userName}");
            echo json_encode(['success' => true, 'message' => 'Receipt re-sent successfully']);
        } catch (Exception $e) {
            http_response_code($e instanceof InvalidArgumentException?409:500);
            echo json_encode(['success' => false, 'error' => $e instanceof InvalidArgumentException?$e->getMessage():'Unable to update this order.']);
        }
    } elseif ($action === 'verify_delivery') {
        if ($role === 'picker') {
            http_response_code(403);
            echo json_encode(['success' => false, 'error' => 'Picker role cannot verify delivery']);
            exit;
        }

        $idStr = $decoded['id'] ?? null;
        $otp = $decoded['otp'] ?? '';

        if (!$idStr || !$otp) {
            http_response_code(400);
            echo json_encode(['success' => false, 'error' => 'Order ID and code are required']);
            exit;
        }

        $id = str_replace('ORD-', '', $idStr);

        checkRateLimit($pdo,10,60,'admin_delivery_verify');
        try {

            $pdo->beginTransaction();
            $stmt = $pdo->prepare("SELECT delivery_otp, status, delivery_method FROM orders WHERE id = ? FOR UPDATE");
            $stmt->execute([$id]);
            $order = $stmt->fetch();

            if (!$order) {
                http_response_code(404);
                echo json_encode(['success' => false, 'error' => 'Order not found']);
                exit;
            }

            if($order['status']!=='shipped'||empty($order['delivery_otp'])){$pdo->rollBack();sendResponse(false,'Only dispatched orders can be completed with a customer code.',null,409);}
            $isPickupOrder = ($order['delivery_method'] ?? 'pickup') === 'pickup';

            if ($order['status'] === 'delivered') {
                $already = $isPickupOrder ? 'This order has already been picked up' : 'This order has already been delivered';
                echo json_encode(['success' => false, 'error' => $already]);
                exit;
            }

            if (!hash_equals((string)$order['delivery_otp'], (string)$otp)) {
                $pdo->rollBack();
                $invalid = $isPickupOrder ? 'Invalid pickup code. Please check with the customer.' : 'Invalid Delivery Code. Please check with the customer.';
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => $invalid]);
                exit;
            }


            $updateStmt = $pdo->prepare("UPDATE orders SET status = 'delivered', delivered_at = NOW() WHERE id = ?");
            $updateStmt->execute([$id]);

            $userStmt = $pdo->prepare("SELECT user_id FROM orders WHERE id = ?");
            $userStmt->execute([$id]);
            $order = $userStmt->fetch();
            if ($order) {
                updateUserLevel($order['user_id'], $pdo);
            }

            logger('ok', 'ORDERS', "Order {$idStr} verified and " . ($isPickupOrder ? 'PICKED UP' : 'DELIVERED') . " via code by {$userName}");

            $pdo->prepare("INSERT INTO order_status_logs (order_id,status_key,message) VALUES (?,'delivered','Customer handover verified by staff')")->execute([$id]);
            $pdo->commit();
            $successMsg = $isPickupOrder ? 'Pickup verified successfully! Order marked as completed.' : 'Delivery verified successfully! Order marked as Delivered.';
            echo json_encode(['success' => true, 'message' => $successMsg]);
        } catch (PDOException $e) {
            if($pdo->inTransaction())$pdo->rollBack();
            http_response_code($e instanceof InvalidArgumentException?409:500);
            echo json_encode(['success' => false, 'error' => $e instanceof InvalidArgumentException?$e->getMessage():'Unable to update this order.']);
        }
    } else { sendResponse(false,'Invalid action.',null,400); }
} else {
    http_response_code(405);
    echo json_encode(['success' => false, 'error' => 'Method not allowed']);
}
