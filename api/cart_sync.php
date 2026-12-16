<?php
// backend/cart_sync.php
require_once __DIR__ . '/../app/db.php';
require_once __DIR__ . '/../app/security.php';

header('Content-Type: application/json');

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $userId = authenticate($pdo, false);
    if (!$userId) {
        http_response_code(401);
        echo json_encode(['success' => false, 'cart' => []]);
        exit;
    }

    $stmt = $pdo->prepare("SELECT cart_data FROM abandoned_carts WHERE user_id = ? AND status IN ('active', 'abandoned') ORDER BY last_updated DESC LIMIT 1");
    $stmt->execute([$userId]);
    $row = $stmt->fetch();
    $cart = $row ? (json_decode($row['cart_data'], true) ?? []) : [];

    require_once __DIR__.'/../app/checkout.php';
    foreach($cart as &$line){
        try{$canonical=normalizeCheckoutItems([$line])[0];$q=$pdo->prepare('SELECT price,discount_percent,sale_ends_at,status,shipping_fee_cents FROM products WHERE id=?');$q->execute([$canonical['id']]);$product=$q->fetch(PDO::FETCH_ASSOC);
            if(!$product||$product['status']!=='active')throw new InvalidArgumentException('Unavailable product');
            $variant=checkoutVariant($pdo,$canonical);$line['price']=checkoutLinePrice($pdo,$product,$canonical);$line['original_price']=max(0,(float)$product['price']+(float)($variant['price_modifier']??0));
            $line['selected_color']=checkoutSelectedColor($pdo,$canonical,$variant);$line['selectedColor']=$line['selected_color']??'Default';$line['selected_attributes']=$variant['attributes']??null;
            $line['discount_percent']=$product['discount_percent'];$line['sale_ends_at']=$product['sale_ends_at'];
            $line['shipping_fee_cents']=(int)$product['shipping_fee_cents'];
            $line['product_id']=$canonical['id'];$line['variant_id']=$canonical['variant_id']??null;$line['variant_sku']=$variant['sku']??null;$line['unavailable']=false;
        }catch(InvalidArgumentException $e){$line['unavailable']=true;}
    }unset($line);
    echo json_encode(['success' => true, 'cart' => $cart]);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    // Persist carts only for authenticated accounts. This endpoint sends no messages.
    $userId = authenticate($pdo, false); // don't exit if fails, just return below

    if (!$userId) {
        http_response_code(401);
        echo json_encode(['error' => 'Authentication required']);
        exit;
    }

    $content = trim(file_get_contents("php://input"));
    $decoded = json_decode($content, true);

    if (!is_array($decoded) || !is_array($decoded['cart']??null) || !array_is_list($decoded['cart']) || count($decoded['cart'])>100 || strlen($content)>2*1024*1024) {
        http_response_code(400);
        echo json_encode(['error' => 'Invalid JSON payload']);
        exit;
    }

    require_once __DIR__.'/../app/checkout.php';
    foreach($decoded['cart'] as $line){
        try {$canonical=normalizeCheckoutItems([$line])[0];$line['id']=$canonical['id'];}catch(InvalidArgumentException $e){http_response_code(400);echo json_encode(['success'=>false,'message'=>$e->getMessage()]);exit;}
        if(!is_array($line)||!filter_var($line['id']??$line['product_id']??null,FILTER_VALIDATE_INT)||(int)($line['id']??$line['product_id']??0)<1||!filter_var($line['quantity']??null,FILTER_VALIDATE_INT)||(int)$line['quantity']<1||(int)$line['quantity']>999){http_response_code(400);echo json_encode(['success'=>false,'message'=>'Cart items require a valid product ID and whole quantity from 1 to 999.']);exit;}
    }
    $cartData = json_encode($decoded['cart']);

    try {
        // Check if an active/abandoned cart exists for this user
        $stmt = $pdo->prepare("SELECT id FROM abandoned_carts WHERE user_id = ? AND status IN ('active', 'abandoned') LIMIT 1");
        $stmt->execute([$userId]);
        $existingId = $stmt->fetchColumn();

        if (empty($decoded['cart'])) {
            // Retain the legacy storage marker for a cleared cart; it does not prove recovery.
            if ($existingId) {
                $pdo->prepare("UPDATE abandoned_carts SET status = 'recovered', cart_data = '[]', last_updated=CURRENT_TIMESTAMP WHERE id = ?")->execute([$existingId]);
            }
            echo json_encode(['success' => true, 'message' => 'Cart cleared. This does not indicate a purchase.']);
            exit;
        }

        if ($existingId) {
            // Update existing cart, reset status to active since they just touched it
            $upd = $pdo->prepare("UPDATE abandoned_carts SET cart_data = ?, status = 'active', last_updated = CURRENT_TIMESTAMP WHERE id = ?");
            $upd->execute([$cartData, $existingId]);
        } else {
            // Insert new cart
            $ins = $pdo->prepare("INSERT INTO abandoned_carts (user_id, cart_data, status) VALUES (?, ?, 'active')");
            $ins->execute([$userId, $cartData]);
        }

        echo json_encode(['success' => true]);
    } catch (Exception $e) {
        error_log("Cart sync error: " . $e->getMessage());
        http_response_code(500);
        echo json_encode(['error' => 'Failed to sync cart']);
    }
    exit;
} else {
    http_response_code(405);
    echo json_encode(['error' => 'Method Not Allowed']);
}
