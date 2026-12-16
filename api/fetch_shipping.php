<?php
// api/fetch_shipping.php
require_once __DIR__ . '/../app/db.php';
require_once __DIR__ . '/../app/security.php';

header('Content-Type: application/json');

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $content = trim(file_get_contents("php://input"));
    $decoded = json_decode($content, true);

    if (!is_array($decoded)) {
        http_response_code(400);
        echo json_encode(['success' => false, 'message' => 'Invalid JSON payload']);
        exit;
    }

    $region = sanitizeInput($decoded['region'] ?? '');
    $subtotal = (float)($decoded['subtotal'] ?? 0);

    $method=$decoded['delivery_method']??'door_to_door';
    if(!in_array($method,['door_to_door','pickup'],true))sendResponse(false,'Invalid delivery method.',null,400);
    if ($method==='door_to_door' && empty($region)) {
        echo json_encode(['success' => false, 'message' => 'Region is required', 'fee' => 0]);
        exit;
    }

    try {
        $itemCents=quoteItemShipping($pdo,$decoded['items']??[],$subtotal);
        if($method==='pickup'){
            $id=filter_var($decoded['pickup_location_id']??null,FILTER_VALIDATE_INT);
            if(!$id||$id<1)throw new InvalidArgumentException('Select a pickup location.');
            $q=$pdo->prepare('SELECT fee,city FROM pickup_locations WHERE id=? AND is_active=1');$q->execute([$id]);$location=$q->fetch(PDO::FETCH_ASSOC);
            if(!$location)throw new InvalidArgumentException('Pickup location is unavailable.');
            $shippingInfo=['fee'=>(float)$location['fee'],'city'=>$location['city']];
        }else $shippingInfo = calculateRegionalShipping($region, $subtotal, $pdo);
        $totals=shippingTotals((float)$shippingInfo['fee'],$itemCents);

        echo json_encode([
            'success' => true,
            ...$totals,
            'city' => $shippingInfo['city'],
            'is_discounted' => $method==='door_to_door' && $subtotal >= 1500,
            'includes_items' => array_key_exists('items',$decoded)
        ]);
    } catch (InvalidArgumentException $e) {
        sendResponse(false,$e->getMessage(),null,400);
    } catch (Exception $e) {
        http_response_code(500);
        echo json_encode(['success' => false, 'message' => 'Failed to calculate shipping']);
    }
} else {
    http_response_code(405);
    echo json_encode(['success' => false, 'message' => 'Method not allowed']);
}
