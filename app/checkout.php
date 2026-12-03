<?php
/** Validate once before pricing, reserving, or persisting checkout lines. */
function normalizeCheckoutItems(mixed $items): array
{
    if (!is_array($items) || $items === [] || !array_is_list($items)) {
        throw new InvalidArgumentException(
            "A non-empty list of items is required.",
        );
    }
    $normalized = [];
    foreach ($items as $item) {
        if (!is_array($item)) {
            throw new InvalidArgumentException("Invalid checkout item.");
        }
        $id = $item["product_id"] ?? ($item["id"] ?? null);
        $variantId = $item["variant_id"] ?? null;
        if (
            is_string($id) &&
            preg_match('/^([1-9][0-9]*)-([1-9][0-9]*)$/D', $id, $parts)
        ) {
            $id = $parts[1];
            $variantId = $variantId ?? $parts[2];
        }
        if (
            $variantId !== null &&
            ((!is_int($variantId) && !is_string($variantId)) ||
                (!preg_match('/^[1-9][0-9]*$/D', (string) $variantId) ||
                    filter_var($variantId, FILTER_VALIDATE_INT) === false))
        ) {
            throw new InvalidArgumentException("Invalid product variant.");
        }
        $variantId = $variantId === null ? null : (int) $variantId;
        $color = $item["selected_color"] ?? null;
        if ($color !== null && (!is_string($color) || strlen($color) > 80)) {
            throw new InvalidArgumentException("Invalid selected color.");
        }
        $quantity = $item["quantity"] ?? null;
        foreach ([$id, $quantity] as $value) {
            if (
                (!is_int($value) && !is_string($value)) ||
                !preg_match('/^[1-9][0-9]*$/D', (string) $value) ||
                filter_var($value, FILTER_VALIDATE_INT) === false
            ) {
                throw new InvalidArgumentException(
                    "Product IDs and quantities must be positive integers.",
                );
            }
        }
        $id = (int) $id;
        $quantity = (int) $quantity;
        $key = sprintf("%020d:%020d:%s", $id, $variantId ?? 0, $color ?? "");
        $existing = $normalized[$key]["quantity"] ?? 0;
        if ($quantity > PHP_INT_MAX - $existing) {
            throw new InvalidArgumentException("Quantity is too large.");
        }
        $normalized[$key] = ["id" => $id, "quantity" => $existing + $quantity];
        if ($variantId !== null) {
            $normalized[$key]["variant_id"] = $variantId;
        }
        if ($color !== null) {
            $normalized[$key]["selected_color"] = $color;
        }
    }
    ksort($normalized, SORT_STRING);
    return array_values($normalized);
}

function checkoutTotal(
    float $subtotal,
    float $discount,
    float $vatRate,
    float $shippingFee,
): float {
    $taxable = max(0, $subtotal - $discount);
    return round(
        $taxable + round($taxable * ($vatRate / 100), 2) + max(0, $shippingFee),
        2,
    );
}

/** Pending orders only reserve stock; physical stock changes on completion. */
function restoreCancelledOrderStock(
    PDO $pdo,
    int $orderId,
    string $previousStatus,
): void {
    if ($previousStatus !== "processing") {
        return;
    }
    $items = $pdo->prepare(
        "SELECT product_id, quantity FROM order_items WHERE order_id = ? ORDER BY product_id",
    );
    $items->execute([$orderId]);
    $restore = $pdo->prepare(
        "UPDATE products SET stock_quantity = stock_quantity + ? WHERE id = ?",
    );
    foreach ($items->fetchAll() as $item) {
        if ((int) $item["quantity"] <= 0) {
            throw new RuntimeException("Invalid stored order quantity.");
        }
        $restore->execute([$item["quantity"], $item["product_id"]]);
    }
}

/** Variant values always come from the catalog, never the submitted price/SKU. */
function checkoutVariant(PDO $pdo, array $item, bool $lock = false): ?array
{
    if (empty($item["variant_id"])) {
        return null;
    }
    $q = $pdo->prepare(
        "SELECT id,sku,attributes,price_modifier,stock_quantity FROM product_variants WHERE id=? AND product_id=?" .
            ($lock ? " FOR UPDATE" : ""),
    );
    $q->execute([$item["variant_id"], $item["id"]]);
    $variant = $q->fetch(PDO::FETCH_ASSOC);
    if (!$variant) {
        throw new InvalidArgumentException(
            "The selected variant is unavailable.",
        );
    }
    return $variant;
}
function checkoutLinePrice(
    PDO $pdo,
    array $product,
    array $item,
    bool $lock = false,
): float {
    $variant = checkoutVariant($pdo, $item, $lock);
    return round(
        max(
            0,
            getEffectivePrice($product) +
                (float) ($variant["price_modifier"] ?? 0),
        ),
        2,
    );
}
function availableVariantStock(
    PDO $pdo,
    int $productId,
    array $variant,
    int $parentStock,
): int {
    $q = $pdo->prepare(
        "SELECT COALESCE(SUM(oi.quantity),0) FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.product_id=? AND oi.variant_id=? AND o.status='pending' AND COALESCE(o.reserved_at,o.created_at)>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL ? MINUTE) AND (o.last_activity_at IS NULL OR o.last_activity_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 2 MINUTE))",
    );
    $q->execute([$productId, $variant["id"], $parentStock < 10 ? 5 : 20]);
    return max(0, (int) $variant["stock_quantity"] - (int) $q->fetchColumn());
}
/** A mixed-variant return must be quarantined until its exact variant is identified. */
function restockOrderVariant(
    PDO $pdo,
    int $orderId,
    int $productId,
    int $quantity,
): void {
    $q = $pdo->prepare(
        "SELECT DISTINCT variant_id FROM order_items WHERE order_id=? AND product_id=?",
    );
    $q->execute([$orderId, $productId]);
    $ids = $q->fetchAll(PDO::FETCH_COLUMN);
    if (count($ids) > 1 && count(array_filter($ids))) {
        throw new InvalidArgumentException(
            "Mixed variants require quarantine and an exact variant inventory adjustment after inspection.",
        );
    }
    if (count($ids) === 1 && $ids[0]) {
        $pdo->prepare(
            "UPDATE product_variants SET stock_quantity=stock_quantity+? WHERE id=? AND product_id=?",
        )->execute([$quantity, $ids[0], $productId]);
    }
}
