<?php
require __DIR__ . '/../app/cors_middleware.php';
require __DIR__ . '/../app/db.php';
require __DIR__ . '/../app/security.php';

require_once __DIR__ . '/../app/inventory_utils.php';
require_once __DIR__ . '/../app/order_utils.php';
require_once __DIR__ . '/../app/admin_tool_rules.php';
require_once __DIR__ . '/../app/customer_order_timeline.php';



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
if($role==='picker')sendResponse(false,'Use your assigned picking workspace.',null,403);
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
            $timelineState = $pdo->prepare("SELECT * FROM picking_orders WHERE order_id IN ($placeholders)");
            $timelineState->execute($orderIds);
            $workflowByOrder = [];
            foreach ($timelineState->fetchAll(PDO::FETCH_ASSOC) as $workflow) $workflowByOrder[(int)$workflow['order_id']] = $workflow;
            $timelineEvents = $pdo->prepare("SELECT order_id,status_key,created_at FROM order_status_logs WHERE order_id IN ($placeholders) ORDER BY id");
            $timelineEvents->execute($orderIds);
            $eventsByOrder = [];
            foreach ($timelineEvents->fetchAll(PDO::FETCH_ASSOC) as $event) $eventsByOrder[(int)$event['order_id']][] = $event;
            
            $itemStmt = $pdo->prepare("
                SELECT
                    oi.order_id,oi.id as line_id,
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
                $order['fulfilment_timeline'] = customerOrderTimelineFromState(
                    ['id'=>(int)$order['id'],'status'=>$order['status'],'delivery_method'=>$order['delivery_method'],'created_at'=>$order['date']],
                    $workflowByOrder[(int)$order['id']] ?? null,
                    $eventsByOrder[(int)$order['id']] ?? [],
                );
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
    } elseif ($action === 'picker_update' || $action === 'picker_report_missing') {
        sendResponse(false,'Use the assigned picking and independent inspection workspace. Legacy fulfilment shortcuts are retired.',null,410);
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
            $stmt = $pdo->prepare("SELECT status, delivery_method FROM orders WHERE id = ? FOR UPDATE");
            $stmt->execute([$id]);
            $order = $stmt->fetch();

            if (!$order) {
                http_response_code(404);
                echo json_encode(['success' => false, 'error' => 'Order not found']);
                exit;
            }

            if($order['status']!=='shipped'){$pdo->rollBack();sendResponse(false,'Only dispatched orders can be completed with a customer code.',null,409);}
            $isPickupOrder = ($order['delivery_method'] ?? 'pickup') === 'pickup';

            if ($order['status'] === 'delivered') {
                $already = $isPickupOrder ? 'This order has already been picked up' : 'This order has already been delivered';
                echo json_encode(['success' => false, 'error' => $already]);
                exit;
            }

            require_once __DIR__.'/../app/handover.php';
            if (!handoverVerify($pdo,(int)$id,(string)$otp,(int)$userId)) {
                $pdo->commit();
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
