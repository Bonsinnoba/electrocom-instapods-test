<?php
require_once __DIR__ . "/admin_tool_rules.php";
function adminMoney(
    mixed $value,
    string $label = "Amount",
    bool $zero = false,
): int {
    if (
        is_bool($value) ||
        (!is_string($value) && !is_int($value) && !is_float($value)) ||
        !preg_match('/^[0-9]+(?:\.[0-9]{1,2})?$/D', (string) $value)
    ) {
        throw new InvalidArgumentException(
            $label . " must be a money amount with at most two decimal places.",
        );
    }
    $cents = (int) round((float) $value * 100);
    if ($cents < ($zero ? 0 : 1) || $cents > 9999999900) {
        throw new InvalidArgumentException("Invalid " . $label . ".");
    }
    return $cents;
}
function adminOperationKey(array $data): string
{
    $key = $data["idempotency_key"] ?? "";
    if (!is_string($key) || !preg_match('/^[A-Za-z0-9_-]{16,80}$/D', $key)) {
        throw new InvalidArgumentException(
            "A valid operation key is required.",
        );
    }
    return $key;
}
function adminOperationReplay(
    PDO $pdo,
    int $actor,
    string $kind,
    string $key,
    string $hash,
): ?array {
    $st = $pdo->prepare(
        "SELECT actor_id,payload_hash,response_json FROM admin_operations WHERE operation_key=? AND operation_type=?",
    );
    $st->execute([$key, $kind]);
    $row = $st->fetch(PDO::FETCH_ASSOC);
    if (!$row) {
        return null;
    }
    if (
        (int) $row["actor_id"] !== $actor ||
        !hash_equals($row["payload_hash"], $hash)
    ) {
        throw new InvalidArgumentException(
            "This operation key belongs to a different request.",
        );
    }
    return json_decode($row["response_json"], true);
}
function adminOperationSave(
    PDO $pdo,
    int $actor,
    string $kind,
    string $key,
    string $hash,
    array $response,
): void {
    $pdo->prepare(
        "INSERT INTO admin_operations (operation_key,operation_type,actor_id,payload_hash,response_json) VALUES (?,?,?,?,?)",
    )->execute([
        $key,
        $kind,
        $actor,
        $hash,
        json_encode($response, JSON_THROW_ON_ERROR),
    ]);
}
function adminOrderId(mixed $value): int
{
    return adminWholeNumber(
        preg_replace("/^ORD-/i", "", (string) $value),
        "Order ID",
        1,
    );
}
function adminReturnLines(
    PDO $pdo,
    int $orderId,
    ?int $excludeReturnId = null,
): array {
    $q = $pdo->prepare(
        "SELECT oi.id order_item_id,oi.product_id,oi.quantity purchased_qty,oi.price_at_purchase,oi.variant_id,oi.variant_sku,oi.selected_attributes,oi.selected_color,p.name product_name,p.product_code FROM order_items oi JOIN products p ON p.id=oi.product_id WHERE oi.order_id=? ORDER BY oi.id",
    );
    $q->execute([$orderId]);
    $lines = $q->fetchAll(PDO::FETCH_ASSOC);
    $q = $pdo->prepare(
        "SELECT id,product_id,order_item_id,quantity FROM order_returns WHERE order_id=? AND status!='rejected'",
    );
    $q->execute([$orderId]);
    $exact = [];
    $used = [];
    $purchased = [];
    foreach ($lines as $line) {
        $purchased[$line["product_id"]] =
            ($purchased[$line["product_id"]] ?? 0) +
            (int) $line["purchased_qty"];
    }
    foreach ($q->fetchAll(PDO::FETCH_ASSOC) as $r) {
        if ($excludeReturnId !== null && (int) $r["id"] === $excludeReturnId) {
            continue;
        }
        $used[$r["product_id"]] =
            ($used[$r["product_id"]] ?? 0) + (int) $r["quantity"];
        if ($r["order_item_id"]) {
            $exact[$r["order_item_id"]] =
                ($exact[$r["order_item_id"]] ?? 0) + (int) $r["quantity"];
        }
    }
    foreach ($lines as &$line) {
        $line["already_returned"] = $exact[$line["order_item_id"]] ?? 0;
        $line["product_returnable_qty"] = max(
            0,
            $purchased[$line["product_id"]] - ($used[$line["product_id"]] ?? 0),
        );
        $line["returnable_qty"] = min(
            max(0, (int) $line["purchased_qty"] - $line["already_returned"]),
            $line["product_returnable_qty"],
        );
        $parts = [
            $line["product_name"],
            $line["variant_sku"],
            $line["selected_color"],
        ];
        $attributes = json_decode($line["selected_attributes"] ?? "null", true);
        if (is_array($attributes)) {
            foreach ($attributes as $k => $v) {
                if (is_scalar($v)) {
                    $parts[] = $k . ": " . $v;
                }
            }
        }
        $line["line_label"] = implode(
            " · ",
            array_filter($parts, fn($v) => is_string($v) && $v !== ""),
        );
    }
    unset($line);
    return $lines;
}
/** Resolve only purchased lines; product-only legacy input is unambiguous for one line. */
function adminSelectReturnLines(
    PDO $pdo,
    int $orderId,
    mixed $items,
    ?int $excludeReturnId = null,
): array {
    if (
        !is_array($items) ||
        !$items ||
        !array_is_list($items) ||
        count($items) > 100
    ) {
        throw new InvalidArgumentException("Select return items.");
    }
    $lines = adminReturnLines($pdo, $orderId, $excludeReturnId);
    $selected = [];
    foreach ($items as $input) {
        if (!is_array($input)) {
            throw new InvalidArgumentException("Invalid return line.");
        }
        $qty = adminWholeNumber($input["quantity"] ?? 0, "Quantity", 1);
        $id = isset($input["order_item_id"])
            ? adminWholeNumber($input["order_item_id"], "Order line", 1)
            : null;
        $pid = isset($input["product_id"])
            ? adminWholeNumber($input["product_id"], "Product ID", 1)
            : null;
        $matches = array_values(
            array_filter(
                $lines,
                fn($l) => $id !== null
                    ? (int) $l["order_item_id"] === $id
                    : $pid !== null && (int) $l["product_id"] === $pid,
            ),
        );
        if (count($matches) !== 1) {
            throw new InvalidArgumentException(
                "Select the exact purchased variant or order line.",
            );
        }
        $line = $matches[0];
        if ($pid !== null && (int) $line["product_id"] !== $pid) {
            throw new InvalidArgumentException(
                "The return line does not match this product.",
            );
        }
        $key = (int) $line["order_item_id"];
        $sum = ($selected[$key]["quantity"] ?? 0) + $qty;
        if ($sum > (int) $line["returnable_qty"]) {
            throw new InvalidArgumentException(
                "Return quantity exceeds the remaining purchased quantity for this variant.",
            );
        }
        $selected[$key] = $line + ["quantity" => $sum];
        $selected[$key]["quantity"] = $sum;
    }
    $totals = [];
    foreach ($selected as $line) {
        $pid = $line["product_id"];
        $totals[$pid] = ($totals[$pid] ?? 0) + $line["quantity"];
        if ($totals[$pid] > $line["product_returnable_qty"]) {
            throw new InvalidArgumentException(
                "Return quantities exceed the product balance, including earlier unassigned requests.",
            );
        }
    }
    ksort($selected);
    return array_values($selected);
}
function adminRestockReturnLine(PDO $pdo, array $line): void
{
    $q = $pdo->prepare("SELECT id FROM products WHERE id=? FOR UPDATE");
    $q->execute([$line["product_id"]]);
    if (!$q->fetchColumn()) {
        throw new InvalidArgumentException(
            "The purchased product is unavailable for restocking.",
        );
    }
    if (!empty($line["variant_id"])) {
        $catalog = $pdo->prepare(
            "SELECT sku,attributes FROM product_variants WHERE id=? AND product_id=? FOR UPDATE",
        );
        $catalog->execute([$line["variant_id"], $line["product_id"]]);
        $variant = $catalog->fetch(PDO::FETCH_ASSOC);
        $canonical = function ($value) use (&$canonical) {
            if (!is_array($value)) {
                return $value;
            }
            if (!array_is_list($value)) {
                ksort($value);
            }
            foreach ($value as &$child) {
                $child = $canonical($child);
            }
            return $value;
        };
        $snapshot = $line["selected_attributes"] ?? null;
        if (
            !$variant ||
            (!empty($line["variant_sku"]) &&
                $variant["sku"] !== $line["variant_sku"]) ||
            ($snapshot !== null &&
                json_encode($canonical(json_decode($snapshot, true))) !==
                    json_encode(
                        $canonical(
                            json_decode($variant["attributes"] ?? "null", true),
                        ),
                    ))
        ) {
            throw new InvalidArgumentException(
                "The catalog variant identity changed after purchase. Keep the received goods quarantined for inventory review.",
            );
        }

        $q = $pdo->prepare(
            "UPDATE product_variants SET stock_quantity=stock_quantity+? WHERE id=? AND product_id=?",
        );
        $q->execute([
            $line["quantity"],
            $line["variant_id"],
            $line["product_id"],
        ]);
        if ($q->rowCount() !== 1) {
            throw new InvalidArgumentException(
                "The purchased variant is unavailable for restocking. Keep these goods quarantined.",
            );
        }
    }
    $pdo->prepare(
        "UPDATE products SET stock_quantity=stock_quantity+?,version=COALESCE(version,0)+1 WHERE id=?",
    )->execute([$line["quantity"], $line["product_id"]]);
}
function adminReturnEligibility(array $order): array
{
    $hours = ($order["order_type"] ?? "online") === "pos" ? 48 : 168;
    $delivered = $order["delivered_at"] ?? $order["created_at"];
    $time = strtotime($delivered . " UTC");
    return [
        "eligible" =>
            $order["status"] === "delivered" &&
            $time !== false &&
            $time >= time() - $hours * 3600,
        "return_window_hours" => $hours,
    ];
}
function adminRefundQuote(PDO $pdo, array $order): array
{
    $snapshot=$pdo->prepare('SELECT * FROM picking_paid_lines WHERE order_id=?');$snapshot->execute([$order['id']]);$allocations=$snapshot->fetchAll(PDO::FETCH_ASSOC);
    if($allocations){
        $credit=$pdo->prepare("SELECT COALESCE(SUM(COALESCE(refund_cents,credit_cents)),0) FROM picking_shortages WHERE order_id=? AND state IN ('refund_requested','refunded','replacement_refund_requested','replaced')");$credit->execute([$order['id']]);$ceiling=(int)$credit->fetchColumn();
        $returns=$pdo->prepare("SELECT order_item_id,SUM(quantity) qty FROM order_returns WHERE order_id=? AND status IN ('processed','inspected') GROUP BY order_item_id");$returns->execute([$order['id']]);$by=[];foreach($returns->fetchAll(PDO::FETCH_ASSOC) as $r)$by[$r['order_item_id']]=(int)$r['qty'];
        foreach($allocations as $a)if((int)$a['quantity']>0)$ceiling+=(int)floor($a['value_cents']*min((int)$a['quantity'],$by[$a['line_id']]??0)/(int)$a['quantity']);
        $paid=(int)round((float)$order['total_amount']*100);$ceiling=min($paid,$ceiling);
        $used=$pdo->prepare("SELECT COALESCE(SUM(amount),0) FROM refunds WHERE order_id=? AND status!='failed'");$used->execute([$order['id']]);$refunded=(int)round((float)$used->fetchColumn()*100);
        return ['confirmed_return_value'=>$ceiling/100,'already_refunded'=>$refunded/100,'refundable'=>max(0,$ceiling-$refunded)/100];
    }
    $st = $pdo->prepare(
        "SELECT id,product_id,quantity,price_at_purchase FROM order_items WHERE order_id=? ORDER BY price_at_purchase,id",
    );
    $st->execute([$order["id"]]);
    $lines = $st->fetchAll(PDO::FETCH_ASSOC);
    $st = $pdo->prepare(
        "SELECT product_id,order_item_id,quantity FROM order_returns WHERE order_id=? AND status IN ('processed','inspected')",
    );
    $st->execute([$order["id"]]);
    $exact = [];
    $legacy = [];
    foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $r) {
        if ($r["order_item_id"]) {
            $exact[$r["order_item_id"]] =
                ($exact[$r["order_item_id"]] ?? 0) + (int) $r["quantity"];
        } else {
            $legacy[$r["product_id"]] =
                ($legacy[$r["product_id"]] ?? 0) + (int) $r["quantity"];
        }
    }
    $subtotal = 0;
    $value = 0;
    foreach ($lines as $l) {
        $qty = (int) $l["quantity"];
        $price = (float) $l["price_at_purchase"];
        $subtotal += $qty * $price;
        $identified = min($qty, $exact[$l["id"]] ?? 0);
        $unknown = min($qty - $identified, $legacy[$l["product_id"]] ?? 0);
        $legacy[$l["product_id"]] = max(
            0,
            ($legacy[$l["product_id"]] ?? 0) - $unknown,
        );
        $value += ($identified + $unknown) * $price;
    }
    $paid = (int) round((float) $order["total_amount"] * 100);
    $ceiling = min(
        $paid,
        (int) round(
            $value *
                100 *
                ($subtotal > 0
                    ? (float) $order["total_amount"] / $subtotal
                    : 0),
        ),
    );
    $st = $pdo->prepare(
        "SELECT COALESCE(SUM(amount),0) FROM refunds WHERE order_id=? AND status!='failed'",
    );
    $st->execute([$order["id"]]);
    $used = (int) round((float) $st->fetchColumn() * 100);
    return [
        "confirmed_return_value" => $ceiling / 100,
        "already_refunded" => $used / 100,
        "refundable" => max(0, $ceiling - $used) / 100,
    ];
}
function adminShiftSummary(PDO $pdo, array $shift): array
{
    $st = $pdo->prepare(
        "SELECT transaction_type,payment_method,amount FROM pos_ledger WHERE shift_id=?",
    );
    $st->execute([$shift["id"]]);
    $result = [
        "cash_sales" => 0,
        "cash_refunds" => 0,
        "cash_in" => 0,
        "cash_out" => 0,
        "total_sales" => 0,
        "sales_count" => 0,
        "expected_cash" => (float) $shift["opening_cash"],
        "variance" => null,
    ];
    foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $r) {
        $amount = (float) $r["amount"];
        $type = $r["transaction_type"];
        if ($type === "sale") {
            $result["total_sales"] += $amount;
            $result["sales_count"]++;
            if ($r["payment_method"] === "cash") {
                $result["cash_sales"] += $amount;
            }
        } elseif ($type === "refund" && $r["payment_method"] === "cash") {
            $result["cash_refunds"] += $amount;
        } elseif (in_array($type, ["cash_in", "cash_out"], true)) {
            $result[$type] += $amount;
        }
    }
    $result["expected_cash"] = round(
        $result["expected_cash"] +
            $result["cash_sales"] -
            $result["cash_refunds"] +
            $result["cash_in"] -
            $result["cash_out"],
        2,
    );
    if ($shift["closing_cash"] !== null) {
        $result["variance"] = round(
            (float) $shift["closing_cash"] - $result["expected_cash"],
            2,
        );
    }
    return $result;
}
