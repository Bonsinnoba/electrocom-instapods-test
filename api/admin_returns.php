<?php
require_once __DIR__ . "/../app/db.php";
require_once __DIR__ . "/../app/security.php";
require_once __DIR__ . "/../app/admin_finance_tools.php";
require_once __DIR__.'/../app/checkout.php';
header("Content-Type: application/json");
$actor = requireRole(["super", "store_manager"], $pdo);
try {
    if ($_SERVER["REQUEST_METHOD"] === "GET") {
        if (isset($_GET["order_id"])) {
            $id = adminOrderId($_GET["order_id"]);
            $st = $pdo->prepare("SELECT * FROM orders WHERE id=?");
            $st->execute([$id]);
            $order = $st->fetch(PDO::FETCH_ASSOC);
            if (!$order) {
                sendResponse(false, "Order not found.", null, 404);
            }
            sendResponse(
                true,
                "Return details loaded.",
                ["order" => $order, "items" => adminReturnLines($pdo, $id)] +
                    adminReturnEligibility($order),
            );
        }
        $rows = $pdo
            ->query(
                "SELECT r.*,COALESCE(u.name,'Walk-in customer') customer_name,p.name product_name,p.product_code FROM order_returns r JOIN orders o ON o.id=r.order_id LEFT JOIN users u ON u.id=o.user_id JOIN products p ON p.id=r.product_id ORDER BY r.id DESC LIMIT 500",
            )
            ->fetchAll(PDO::FETCH_ASSOC);
        foreach ($rows as &$r) {
            $r["order_display_id"] = "ORD-" . $r["order_id"];
        }
        sendResponse(true, "Returns loaded.", $rows);
    }
    if ($_SERVER["REQUEST_METHOD"] !== "POST") {
        sendResponse(false, "Method not allowed", null, 405);
    }
    $data = json_decode(file_get_contents("php://input"), true);
    if (!is_array($data)) {
        throw new InvalidArgumentException("Invalid request.");
    }
    $action = $data["action"] ?? "create";
    if (!in_array($action, ["create", "approve", "reject"], true)) {
        throw new InvalidArgumentException("Invalid return action.");
    }
    $key = adminOperationKey($data);
    $hash = hash("sha256", json_encode($data));
    $note = trim((string) ($data["reason"] ?? ($data["note"] ?? "")));
    if (strlen($note) < 5 || strlen($note) > 2000) {
        throw new InvalidArgumentException(
            "Provide a clear reason (5–2000 characters).",
        );
    }
    if ($action === "create") {
        $orderId = adminOrderId($data["order_id"] ?? "");
    } else {
        $returnId = adminWholeNumber($data["return_id"] ?? 0, "Return ID", 1);
        $st = $pdo->prepare("SELECT order_id FROM order_returns WHERE id=?");
        $st->execute([$returnId]);
        $orderId = (int) $st->fetchColumn();
        if (!$orderId) {
            throw new InvalidArgumentException("Return not found.");
        }
    }
    $pdo->beginTransaction();
    $st = $pdo->prepare("SELECT * FROM orders WHERE id=? FOR UPDATE");
    $st->execute([$orderId]);
    $order = $st->fetch(PDO::FETCH_ASSOC);
    if (!$order) {
        throw new InvalidArgumentException("Order not found.");
    }
    if ($reply = adminOperationReplay($pdo, $actor, "return", $key, $hash)) {
        $pdo->rollBack();
        sendResponse(true, "Return already recorded.", $reply);
    }
    if (
        $action !== "reject" &&
        ($data["received_confirmed"] ?? false) !== true
    ) {
        throw new InvalidArgumentException(
            "Confirm that the goods have physically been received.",
        );
    }
    $restock = ($data["restock"] ?? false) === true;
    $ids = [];
    if ($action === "create") {
        if (!adminReturnEligibility($order)["eligible"]) {
            throw new InvalidArgumentException(
                "Only delivered orders within the return window are eligible.",
            );
        }
        $items = $data["items"] ?? [];
        if (!is_array($items) || !$items || count($items) > 100) {
            throw new InvalidArgumentException("Select return items.");
        }
        $available = [];
        foreach (adminReturnLines($pdo, $orderId) as $line) {
            $available[$line["product_id"]] = $line["returnable_qty"];
        }
        $quantities = [];
        foreach ($items as $line) {
            $pid = adminWholeNumber($line["product_id"] ?? 0, "Product ID", 1);
            $qty = adminWholeNumber($line["quantity"] ?? 0, "Quantity", 1);
            $quantities[$pid] = ($quantities[$pid] ?? 0) + $qty;
        }
        ksort($quantities);
        foreach ($quantities as $pid => $qty) {
            if ($qty > ($available[$pid] ?? 0)) {
                throw new InvalidArgumentException(
                    "A return quantity exceeds the remaining purchased quantity. Refresh this order.",
                );
            }
            $pdo->prepare(
                "INSERT INTO order_returns(order_id,product_id,quantity,reason,status,processed_by,resolution_note,resolved_at,restock) VALUES (?,?,?,?,'processed',?,?,NOW(),?)",
            )->execute([
                $orderId,
                $pid,
                $qty,
                $note,
                $actor,
                $note,
                (int) $restock,
            ]);
            $ids[] = (int) $pdo->lastInsertId();
            if ($restock) {
                restockOrderVariant($pdo,(int)$orderId,(int)$pid,(int)$qty);
                $pdo->prepare(
                    "UPDATE products SET stock_quantity=stock_quantity+?,version=COALESCE(version,0)+1 WHERE id=?",
                )->execute([$qty, $pid]);
            }
        }
    } else {
        $st = $pdo->prepare(
            "SELECT * FROM order_returns WHERE id=? FOR UPDATE",
        );
        $st->execute([$returnId]);
        $row = $st->fetch(PDO::FETCH_ASSOC);
        if ($row["status"] !== "pending") {
            throw new InvalidArgumentException(
                "This request has already been resolved.",
            );
        }
        if ($action === "approve" && $order["status"] !== "delivered") {
            throw new InvalidArgumentException(
                "Only delivered goods can be approved for a physical return.",
            );
        }
        if ($action === "approve") {
            $st = $pdo->prepare(
                "SELECT SUM(quantity) FROM order_items WHERE order_id=? AND product_id=?",
            );
            $st->execute([$orderId, $row["product_id"]]);
            $purchased = (int) $st->fetchColumn();
            $st = $pdo->prepare(
                "SELECT COALESCE(SUM(quantity),0) FROM order_returns WHERE order_id=? AND product_id=? AND status!='rejected'",
            );
            $st->execute([$orderId, $row["product_id"]]);
            if ((int) $st->fetchColumn() > $purchased) {
                throw new InvalidArgumentException(
                    "Return requests exceed purchased quantity. Reject the excess request before approving.",
                );
            }
        }
        $status = $action === "approve" ? "processed" : "rejected";
        $pdo->prepare(
            "UPDATE order_returns SET status=?,processed_by=?,resolution_note=?,resolved_at=NOW(),restock=? WHERE id=?",
        )->execute([
            $status,
            $actor,
            $note,
            (int) ($action === "approve" && $restock),
            $returnId,
        ]);
        if ($action === "approve" && $restock) {
            restockOrderVariant($pdo,(int)$orderId,(int)$row["product_id"],(int)$row["quantity"]);
            $pdo->prepare(
                "UPDATE products SET stock_quantity=stock_quantity+?,version=COALESCE(version,0)+1 WHERE id=?",
            )->execute([$row["quantity"], $row["product_id"]]);
        }
        $ids = [$returnId];
    }
    if ($action !== "create" && !empty($order["user_id"])) {
        $pdo->prepare(
            "INSERT INTO notifications(user_id,title,message,type) VALUES (?,'Return request update',?,'info')",
        )->execute([
            $order["user_id"],
            "Your return request for ORD-" .
            $orderId .
            " was " .
            ($action === "approve"
                ? "approved. Staff will review any refund."
                : "rejected.") .
            " Note: " .
            $note,
        ]);
    }
    $reply = ["return_ids" => $ids, "order_id" => $orderId];
    adminOperationSave($pdo, $actor, "return", $key, $hash, $reply);
    $pdo->commit();
    sendResponse(true, "Return decision recorded.", $reply);
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log("Return tool: " . $e->getMessage());
    sendResponse(
        false,
        $e instanceof InvalidArgumentException
            ? $e->getMessage()
            : "Unable to record the return.",
        null,
        $e instanceof InvalidArgumentException ? 409 : 500,
    );
}
