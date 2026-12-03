<?php
require_once __DIR__ . '/checkout.php';

/** Quote an admin-managed coupon against current, server-priced products. */
function quoteCheckoutCoupon(PDO $pdo, string $code, array $items): array
{
    $items = normalizeCheckoutItems($items);
    $statement = $pdo->prepare('SELECT * FROM coupons WHERE code = ?');
    $statement->execute([strtoupper(trim($code))]);
    $coupon = $statement->fetch(PDO::FETCH_ASSOC);
    if (!$coupon || (int)$coupon['is_active'] !== 1) {
        throw new InvalidArgumentException('Invalid or inactive coupon code.');
    }
    if (!empty($coupon['valid_until']) && strtotime($coupon['valid_until']) <= time()) {
        throw new InvalidArgumentException('This coupon has expired.');
    }
    if ($coupon['max_uses'] !== null && (int)$coupon['current_uses'] >= (int)$coupon['max_uses']) {
        throw new InvalidArgumentException('This coupon has reached its usage limit.');
    }
    $statement = $pdo->prepare('SELECT product_id FROM coupon_products WHERE coupon_id = ?');
    $statement->execute([$coupon['id']]);
    $productIds = array_map('intval', $statement->fetchAll(PDO::FETCH_COLUMN));
    $statement = $pdo->prepare('SELECT category FROM coupon_categories WHERE coupon_id = ?');
    $statement->execute([$coupon['id']]);
    $categories = array_map(static fn($category) => strtolower(trim($category)), $statement->fetchAll(PDO::FETCH_COLUMN));
    $restricted = $productIds !== [] || $categories !== [];
    $productStatement = $pdo->prepare('SELECT id, status, category, price, discount_percent, sale_ends_at FROM products WHERE id = ?');
    $subtotal = 0.0;
    $applicableTotal = 0.0;
    foreach ($items as $item) {
        $productStatement->execute([$item['id']]);
        $product = $productStatement->fetch(PDO::FETCH_ASSOC);
        if (!$product || ($product['status'] ?? '') !== 'active') throw new InvalidArgumentException('A selected product is unavailable.');
        $lineTotal = checkoutLinePrice($pdo,$product,$item) * $item['quantity'];
        $subtotal += $lineTotal;
        if (!$restricted || in_array($item['id'], $productIds, true)
            || in_array(strtolower(trim($product['category'] ?? '')), $categories, true)) {
            $applicableTotal += $lineTotal;
        }
    }
    if ($subtotal < (float)$coupon['min_spend']) {
        throw new InvalidArgumentException('Minimum spend of GH₵' . number_format((float)$coupon['min_spend'], 2) . ' required.');
    }
    if ($restricted && $applicableTotal <= 0) {
        throw new InvalidArgumentException('This coupon does not apply to the selected products.');
    }
    $value = max(0.0, (float)$coupon['discount_value']);
    if ($coupon['discount_type'] === 'percent') {
        $discount = $applicableTotal * min(100.0, $value) / 100;
    } elseif ($coupon['discount_type'] === 'fixed') {
        $discount = $value;
    } else {
        throw new InvalidArgumentException('This coupon has an invalid discount type.');
    }
    return [
        'id' => (int)$coupon['id'], 'code' => $coupon['code'],
        'type' => $coupon['discount_type'], 'value' => $value,
        'discountAmount' => round(min($discount, $applicableTotal), 2),
        'applicableTotal' => round($applicableTotal, 2),
    ];
}
