<?php
require_once __DIR__ . "/../app/db.php";
require_once __DIR__ . "/../app/security.php";
require_once __DIR__ . "/../app/admin_finance_tools.php";
header("Content-Type: application/json");
$actor = authenticate($pdo);
try {
    if ($_SERVER["REQUEST_METHOD"] === "GET") {
        if (($_GET["select_items"] ?? "") === "1") {
            $id = adminOrderId($_GET["order_id"] ?? "");
            $q = $pdo->prepare(
                "SELECT id,status,order_type,created_at,delivered_at FROM orders WHERE id=? AND user_id=?",
            );
            $q->execute([$id, $actor]);
            $order = $q->fetch(PDO::FETCH_ASSOC);
            if (!$order) {
                sendResponse(false, "Order not found.", null, 404);
            }
            sendResponse(
                true,
                "Purchased return lines loaded.",
                ["id" => $id, "items" => adminReturnLines($pdo, $id)] +
                    adminReturnEligibility($order),
            );
        }
        $where = "o.user_id=?";
        $args = [$actor];
        if (isset($_GET["order_id"])) {
            $where .= " AND o.id=?";
            $args[] = adminOrderId($_GET["order_id"]);
        }
        $st = $pdo->prepare(
            "SELECT r.*,p.name product_name,oi.variant_sku,oi.selected_color FROM order_returns r JOIN orders o ON o.id=r.order_id JOIN products p ON p.id=r.product_id LEFT JOIN order_items oi ON oi.id=r.order_item_id AND oi.order_id=r.order_id WHERE $where ORDER BY r.id DESC LIMIT 200",
        );
        $st->execute($args);
        sendResponse(true, "Requests loaded.", $st->fetchAll(PDO::FETCH_ASSOC));
    }
    if ($_SERVER["REQUEST_METHOD"] !== "POST") {
        sendResponse(false, "Method not allowed", null, 405);
    }
    $data = json_decode(file_get_contents("php://input"), true);
    if (!is_array($data)) {
        throw new InvalidArgumentException("Invalid request.");
    }
    $orderId = adminOrderId($data["order_id"] ?? "");
    $reason = trim((string) ($data["reason"] ?? ""));
    if (strlen($reason) < 5 || strlen($reason) > 2000) {
        throw new InvalidArgumentException("Provide a clear return reason.");
    }
    $items = $data["items"] ?? [];
    if (!is_array($items) || !$items || count($items) > 100) {
        throw new InvalidArgumentException("Select return items.");
    }
    $hash = hash("sha256", json_encode([$orderId, $items, $reason]));
    $key = isset($data["idempotency_key"]) ? adminOperationKey($data) : $hash;
    $pdo->beginTransaction();
    $st = $pdo->prepare(
        "SELECT * FROM orders WHERE id=? AND user_id=? FOR UPDATE",
    );
    $st->execute([$orderId, $actor]);
    $order = $st->fetch(PDO::FETCH_ASSOC);
    if (!$order) {
        throw new InvalidArgumentException("Order not found.");
    }
    if (
        $reply = adminOperationReplay(
            $pdo,
            $actor,
            "customer-return",
            $key,
            $hash,
        )
    ) {
        $pdo->rollBack();
        sendResponse(true, "Request already recorded.", $reply);
    }
    if (!adminReturnEligibility($order)["eligible"]) {
        throw new InvalidArgumentException(
            "This order is outside its return eligibility window.",
        );
    }
    $selected = adminSelectReturnLines($pdo, $orderId, $items);
    $ids = [];
    foreach ($selected as $line) {
        $pdo->prepare(
            "INSERT INTO order_returns(order_id,product_id,order_item_id,quantity,reason,status,restock) VALUES (?,?,?,?,?,'pending',0)",
        )->execute([
            $orderId,
            $line["product_id"],
            $line["order_item_id"],
            $line["quantity"],
            $reason,
        ]);
        $ids[] = (int) $pdo->lastInsertId();
    }
    $pdo->prepare(
        "INSERT INTO notifications(user_id,title,message,type,audience,recipient_role) SELECT id,'Return request received',?,'info','staff',role FROM users WHERE role IN ('super','store_manager')",
    )->execute([
        "A customer requested a return for ORD-" .
        $orderId .
        ". Review the Returns workspace.",
    ]);
    $reply = ["return_ids" => $ids];
    adminOperationSave($pdo, $actor, "customer-return", $key, $hash, $reply);
    $pdo->commit();
    sendResponse(true, "Return request recorded for staff review.", $reply);
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    sendResponse(
        false,
        $e instanceof InvalidArgumentException
            ? $e->getMessage()
            : "Unable to record this request.",
        null,
        $e instanceof InvalidArgumentException ? 409 : 500,
    );
}
