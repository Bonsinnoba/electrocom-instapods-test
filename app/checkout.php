<?php
/** Validate once before pricing, reserving, or persisting checkout lines. */
function normalizeCheckoutItems(mixed $items): array
{
    if (!is_array($items) || $items === [] || !array_is_list($items)) {
        throw new InvalidArgumentException('A non-empty list of items is required.');
    }
    $normalized = [];
    foreach ($items as $item) {
        if (!is_array($item)) throw new InvalidArgumentException('Invalid checkout item.');
        $id = $item['id'] ?? null;
        $quantity = $item['quantity'] ?? null;
        foreach ([$id, $quantity] as $value) {
            if ((!is_int($value) && !is_string($value)) || !preg_match('/^[1-9][0-9]*$/D', (string)$value)
                || filter_var($value, FILTER_VALIDATE_INT) === false) {
                throw new InvalidArgumentException('Product IDs and quantities must be positive integers.');
            }
        }
        $id = (int)$id;
        $quantity = (int)$quantity;
        $existing = $normalized[$id]['quantity'] ?? 0;
        if ($quantity > PHP_INT_MAX - $existing) throw new InvalidArgumentException('Quantity is too large.');
        $normalized[$id] = ['id' => $id, 'quantity' => $existing + $quantity];
    }
    ksort($normalized, SORT_NUMERIC);
    return array_values($normalized);
}

function checkoutTotal(float $subtotal, float $discount, float $vatRate, float $shippingFee): float
{
    $taxable = max(0, $subtotal - $discount);
    return round($taxable + round($taxable * ($vatRate / 100), 2) + max(0, $shippingFee), 2);
}

/** Pending orders only reserve stock; physical stock changes on completion. */
function restoreCancelledOrderStock(PDO $pdo, int $orderId, string $previousStatus): void
{
    if ($previousStatus !== 'processing') return;
    $items = $pdo->prepare('SELECT product_id, quantity FROM order_items WHERE order_id = ? ORDER BY product_id');
    $items->execute([$orderId]);
    $restore = $pdo->prepare('UPDATE products SET stock_quantity = stock_quantity + ? WHERE id = ?');
    foreach ($items->fetchAll() as $item) {
        if ((int)$item['quantity'] <= 0) throw new RuntimeException('Invalid stored order quantity.');
        $restore->execute([$item['quantity'], $item['product_id']]);
    }
}
