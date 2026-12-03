<?php
// backend/track_order.php
require_once __DIR__ . '/../app/db.php';
require_once __DIR__ . '/../app/cors_middleware.php';

require_once __DIR__.'/../app/security.php';
checkRateLimit($pdo,30,600,'order_tracking');
$viewer=authenticate($pdo,false);
header('Content-Type: application/json');

if ($_SERVER['REQUEST_METHOD'] === 'GET' || $_SERVER['REQUEST_METHOD'] === 'POST') {
    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        $content = trim(file_get_contents("php://input"));
        $decoded = json_decode($content, true);
        $orderIdStr = $decoded['order_id'] ?? '';
        $email = $decoded['email'] ?? '';
    } else {
        $orderIdStr = $_GET['order_id'] ?? '';
        $email = $_GET['email'] ?? '';
    }

    if (empty($orderIdStr) || empty($email)) {
        http_response_code(400);
        echo json_encode(['error' => 'Order ID and Email are required']);
        exit;
    }

    if (!$viewer && preg_match('/^(?:ORD-)?[0-9]+$/i',(string)$orderIdStr)) {http_response_code(404);echo json_encode(['error'=>'Order not found or email does not match.']);exit;}
    // Usually orders are referenced directly or by ID if fallback
    $ref = $orderIdStr;
    $id = str_replace('ORD-', '', $orderIdStr);

    try {
        // Query order and verify email matches the user who placed it
        $stmt = $pdo->prepare("
            SELECT o.user_id,o.id, o.payment_reference, o.order_number, o.total_amount, o.status, o.created_at, o.updated_at, o.shipping_address, o.payment_method, o.delivery_method, o.pickup_location_id, u.email, u.name as customer_name
            FROM orders o
            JOIN users u ON o.user_id = u.id
            WHERE (o.payment_reference = ? OR o.order_number = ? OR o.id = ?) AND u.email = ?
        ");
        $stmt->execute([$ref, $ref, $id, $email]);
        $order = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$order) {
            http_response_code(404);
            echo json_encode(['error' => 'Order not found or email does not match.']);
            exit;
        }

        if ($viewer && (int)$order['user_id']!==(int)$viewer) {http_response_code(404);echo json_encode(['error'=>'Order not found or email does not match.']);exit;}
        unset($order['user_id']);
        if(!$viewer)unset($order['shipping_address'],$order['email'],$order['customer_name']);
        $orderId = $order['id'];

        // Fetch order items
        $itemStmt = $pdo->prepare("
            SELECT p.name, oi.quantity as qty, oi.price_at_purchase as price, p.image_url,oi.variant_sku,oi.selected_color
            FROM order_items oi
            JOIN products p ON oi.product_id = p.id
            WHERE oi.order_id = ?
        ");
        $itemStmt->execute([$orderId]);
        $order['items'] = $itemStmt->fetchAll(PDO::FETCH_ASSOC);

        require_once __DIR__.'/../app/customer_order_timeline.php';
        $order['progress']=customerOrderTimeline($pdo,$order);
        $order['timeline']=array_map(fn($step)=>['status'=>$step['key'],'label'=>$step['label'],'date'=>$step['date'],'completed'=>$step['state']!=='upcoming','message'=>$step['message']],$order['progress']['steps']);

        // Add pickup location details if applicable and within deadline
        if ($order['delivery_method'] === 'pickup' && $order['pickup_location_id']) {
            $pickupStmt = $pdo->prepare("SELECT name, address, city, contact_person, contact_phone, pickup_instructions, what_to_bring, id_requirements, pickup_deadline_days FROM pickup_locations WHERE id = ?");
            $pickupStmt->execute([$order['pickup_location_id']]);
            $pickupData = $pickupStmt->fetch(PDO::FETCH_ASSOC);
            
            if ($pickupData) {
                // Calculate pickup deadline
                $orderDate = new DateTime($order['created_at']);
                $deadlineDate = clone $orderDate;
                $deadlineDate->modify('+' . ($pickupData['pickup_deadline_days'] ?? 7) . ' days');
                $now = new DateTime();
                
                // Only include contact info if within deadline
                if ($now <= $deadlineDate) {
                    $order['pickup_location'] = [
                        'name' => $pickupData['name'],
                        'address' => $pickupData['address'],
                        'city' => $pickupData['city'],
                        'contact_person' => $pickupData['contact_person'],
                        'contact_phone' => $pickupData['contact_phone'],
                        'pickup_instructions' => $pickupData['pickup_instructions'],
                        'what_to_bring' => $pickupData['what_to_bring'],
                        'id_requirements' => $pickupData['id_requirements'],
                        'pickup_deadline' => $deadlineDate->format('Y-m-d H:i:s')
                    ];
                } else {
                    // Only show basic info if past deadline
                    $order['pickup_location'] = [
                        'name' => $pickupData['name'],
                        'address' => $pickupData['address'],
                        'city' => $pickupData['city'],
                        'pickup_deadline' => $deadlineDate->format('Y-m-d H:i:s'),
                        'deadline_passed' => true
                    ];
                }
            }
        }

        echo json_encode(['success' => true, 'data' => $order]);
    } catch (Exception $e) {
        error_log("Order tracking error: " . $e->getMessage());
        http_response_code(500);
        echo json_encode(['error' => 'Failed to retrieve tracking information']);
    }
    exit;
} else {
    http_response_code(405);
    echo json_encode(['error' => 'Method Not Allowed']);
}
