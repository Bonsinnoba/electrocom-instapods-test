<?php
require_once __DIR__."/product_colors.php";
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
        $color = $item["selected_color"] ?? $item['selectedColor'] ?? null;
        if(isset($item['selected_color'],$item['selectedColor'])&&$item['selected_color']!==$item['selectedColor'])throw new InvalidArgumentException('Conflicting selected colors.');
        if ($color !== null && (!is_string($color) || strlen($color) > 80)) {
            throw new InvalidArgumentException("Invalid selected color.");
        }
        if(is_string($color)){$color=trim($color);if($color===''||strcasecmp($color,'Default')===0)$color=null;}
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
    if ($variant === null) {
        $options = $pdo->prepare('SELECT id FROM product_variants WHERE product_id=? LIMIT 1');
        $options->execute([$item['id']]);
        if ($options->fetchColumn()) throw new InvalidArgumentException('Choose a product variant before checkout.');
    }
    checkoutSelectedColor($pdo,$item,$variant,$lock);
    $priced=$product;
    $priced['price']=max(0,(float)$product['price']+(float)($variant['price_modifier']??0));
    return round(getEffectivePrice($priced),2);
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
