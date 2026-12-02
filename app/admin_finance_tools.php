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
function adminReturnLines(PDO $pdo, int $orderId): array
{
    $st = $pdo->prepare(
        "SELECT oi.product_id,SUM(oi.quantity) purchased_qty,MIN(oi.price_at_purchase) price_at_purchase,p.name product_name,p.product_code FROM order_items oi JOIN products p ON p.id=oi.product_id WHERE oi.order_id=? GROUP BY oi.product_id,p.name,p.product_code",
    );
    $st->execute([$orderId]);
    $items = $st->fetchAll(PDO::FETCH_ASSOC);
    $st = $pdo->prepare(
        "SELECT product_id,SUM(quantity) total FROM order_returns WHERE order_id=? AND status!='rejected' GROUP BY product_id",
    );
    $st->execute([$orderId]);
    $returned = [];
    foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $r) {
        $returned[$r["product_id"]] = (int) $r["total"];
    }
    foreach ($items as &$item) {
        $item["already_returned"] = $returned[$item["product_id"]] ?? 0;
        $item["returnable_qty"] = max(
            0,
            (int) $item["purchased_qty"] - $item["already_returned"],
        );
    }
    return $items;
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
    $st = $pdo->prepare(
        "SELECT product_id,SUM(quantity) quantity,SUM(quantity*price_at_purchase) value FROM order_items WHERE order_id=? GROUP BY product_id",
    );
    $st->execute([$order["id"]]);
    $lines = $st->fetchAll(PDO::FETCH_ASSOC);
    $subtotal = 0;
    foreach ($lines as $l) {
        $subtotal += (float) $l["value"];
    }
    $st = $pdo->prepare(
        "SELECT product_id,SUM(quantity) quantity FROM order_returns WHERE order_id=? AND status IN ('processed','inspected') GROUP BY product_id",
    );
    $st->execute([$order["id"]]);
    $returned = [];
    foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $r) {
        $returned[$r["product_id"]] = (int) $r["quantity"];
    }
    $value = 0;
    foreach ($lines as $l) {
        $value +=
            (min((int) $l["quantity"], $returned[$l["product_id"]] ?? 0) *
                (float) $l["value"]) /
            max(1, (int) $l["quantity"]);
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
