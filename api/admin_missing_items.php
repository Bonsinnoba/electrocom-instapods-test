<?php
require_once __DIR__ . "/../app/db.php";
require_once __DIR__ . "/../app/security.php";
require_once __DIR__ . "/../app/admin_finance_tools.php";
header("Content-Type: application/json");
$actor = requireRole(["super", "store_manager", "accountant", "picker"], $pdo);
$role = getUserRole($actor, $pdo);
try {
    if ($_SERVER["REQUEST_METHOD"] === "GET") {
        $st = $pdo->query(
            "SELECT mi.*,u.name reported_by_name,ru.name resolved_by_name,o.status order_status,(SELECT c.status FROM missing_item_confirmations c WHERE c.report_id=mi.id ORDER BY c.id DESC LIMIT 1) confirmation_status FROM order_missing_items mi JOIN orders o ON o.id=mi.order_id LEFT JOIN users u ON u.id=mi.reported_by LEFT JOIN users ru ON ru.id=mi.resolved_by ORDER BY mi.id DESC LIMIT 500",
        );
        sendResponse(true, "Reports loaded.", $st->fetchAll(PDO::FETCH_ASSOC));
    }
    if ($_SERVER["REQUEST_METHOD"] !== "POST") {
        sendResponse(false, "Method not allowed", null, 405);
    }
    requireRole(["super", "store_manager"], $pdo);
    $data = json_decode(file_get_contents("php://input"), true);
    if (!is_array($data)) {
        throw new InvalidArgumentException("Invalid request.");
    }
    $id = adminWholeNumber($data["id"] ?? 0, "Report ID", 1);
    $action = $data["action"] ?? "";
    $note = trim((string) ($data["note"] ?? ""));
    if (strlen($note) < 5 || strlen($note) > 255) {
        throw new InvalidArgumentException(
            "Provide a clear resolution note (5–255 characters).",
        );
    }
    $key = adminOperationKey($data);
    $hash = hash("sha256", json_encode($data));
    $st = $pdo->prepare("SELECT order_id FROM order_missing_items WHERE id=?");
    $st->execute([$id]);
    $orderId = (int) $st->fetchColumn();
    if (!$orderId) {
        throw new InvalidArgumentException("Report not found.");
    }
    $pdo->beginTransaction();
    $st = $pdo->prepare("SELECT * FROM orders WHERE id=? FOR UPDATE");
    $st->execute([$orderId]);
    $order = $st->fetch(PDO::FETCH_ASSOC);
    if (
        $reply = adminOperationReplay($pdo, $actor, "missing-item", $key, $hash)
    ) {
        $pdo->rollBack();
        sendResponse(true, "Action already recorded.", $reply);
    }
    $st = $pdo->prepare(
        "SELECT * FROM order_missing_items WHERE id=? FOR UPDATE",
    );
    $st->execute([$id]);
    $report = $st->fetch(PDO::FETCH_ASSOC);
    if (
        !$order ||
        $order["status"] !== "processing" ||
        $report["status"] !== "open"
    ) {
        throw new InvalidArgumentException(
            "Only open reports on orders awaiting fulfilment can be resolved.",
        );
    }
    if ($action === "request_customer_confirmation") {
        if (!$order["user_id"]) {
            throw new InvalidArgumentException(
                "This order has no customer account. Record the customer discussion before resolving.",
            );
        }
        $st = $pdo->prepare(
            "SELECT id FROM missing_item_confirmations WHERE report_id=? AND status='pending'",
        );
        $st->execute([$id]);
        if (!$st->fetchColumn()) {
            $pdo->prepare(
                "INSERT INTO missing_item_confirmations(report_id,order_id,user_id,proposed_options,status) VALUES (?,?,?,?,'pending')",
            )->execute([
                $id,
                $orderId,
                $order["user_id"],
                json_encode([
                    "refund_item",
                    "accept_available",
                    "cancel_order",
                ]),
            ]);
            $pdo->prepare(
                "INSERT INTO notifications(user_id,title,message,type,audience) VALUES (?,'Order action required',?,'order','customer')",
            )->execute([
                $order["user_id"],
                "An item in ORD-" .
                $orderId .
                " is unavailable. Open your order notifications to choose an alternative resolution.",
            ]);
            $pdo->prepare(
                "UPDATE order_missing_items SET customer_notified_at=NOW() WHERE id=?",
            )->execute([$id]);
        }
    } elseif ($action === "resolve_found") {
        if (($data["found_confirmed"] ?? false) !== true) {
            throw new InvalidArgumentException(
                "Confirm that the original ordered goods were found and picked.",
            );
        }
        $pdo->prepare(
            "UPDATE order_missing_items SET status='resolved',resolved_at=NOW(),resolved_by=?,resolution_note=? WHERE id=?",
        )->execute([$actor, $note, $id]);
        $pdo->prepare(
            "UPDATE missing_item_confirmations SET status='expired' WHERE report_id=? AND status='pending'",
        )->execute([$id]);
    } elseif ($action === "apply_customer_resolution") {
        $choice = $data["resolution"] ?? "";
        if (
            !in_array(
                $choice,
                ["refund_item", "accept_available", "cancel_order"],
                true,
            )
        ) {
            throw new InvalidArgumentException(
                "Choose a supported resolution.",
            );
        }
        $st = $pdo->prepare(
            "SELECT customer_choice FROM missing_item_confirmations WHERE report_id=? AND status='confirmed' ORDER BY id DESC LIMIT 1",
        );
        $st->execute([$id]);
        $confirmed = $st->fetchColumn();
        if (
            $confirmed !== $choice &&
            ($data["customer_contact_confirmed"] ?? false) !== true
        ) {
            throw new InvalidArgumentException(
                "Confirm the customer agreed to this resolution.",
            );
        }
        $st = $pdo->prepare(
            "SELECT product_id,SUM(quantity) quantity FROM order_items WHERE order_id=? GROUP BY product_id ORDER BY product_id",
        );
        $st->execute([$orderId]);
        $lines = $st->fetchAll(PDO::FETCH_ASSOC);
        $remaining = [];
        foreach (adminReturnLines($pdo, $orderId) as $l) {
            $remaining[$l["product_id"]] = $l["product_returnable_qty"];
        }
        $targets =
            $choice === "cancel_order"
                ? $lines
                : [
                    [
                        "product_id" => $report["product_id"],
                        "quantity" => $report["qty_missing"],
                    ],
                ];
        $sourceUsed = false;
        foreach ($targets as $line) {
            $pid = (int) $line["product_id"];
            $qty =
                $choice === "cancel_order"
                    ? $remaining[$pid] ?? 0
                    : (int) $line["quantity"];
            if ($qty <= 0) {
                continue;
            }
            if ($qty > ($remaining[$pid] ?? 0)) {
                throw new InvalidArgumentException(
                    "Missing quantity conflicts with another return. Refresh this order.",
                );
            }
            $missing = $qty;
            if ($choice === "cancel_order") {
                $st = $pdo->prepare(
                    "SELECT COALESCE(SUM(qty_missing),0) FROM order_missing_items WHERE order_id=? AND product_id=? AND status='open'",
                );
                $st->execute([$orderId, $pid]);
                $missing = min($qty, (int) $st->fetchColumn());
            }
            foreach (
                [0 => $missing, 1 => $qty - $missing]
                as $restock => $count
            ) {
                if (!$count) {
                    continue;
                }
                $source = $sourceUsed ? null : $id;
                $sourceUsed = true;
                $pdo->prepare(
                    "INSERT INTO order_returns(order_id,product_id,quantity,reason,status,processed_by,resolution_note,resolved_at,restock,source_report_id) VALUES (?,?,?,?,'inspected',?,?,NOW(),?,?)",
                )->execute([
                    $orderId,
                    $pid,
                    $count,
                    "Unavailable item: " . $note,
                    $actor,
                    $note,
                    $restock,
                    $source,
                ]);
                if ($restock) {
                    $pdo->prepare(
                        "UPDATE products SET stock_quantity=stock_quantity+?,version=COALESCE(version,0)+1 WHERE id=?",
                    )->execute([$count, $pid]);
                }
            }
        }
        if (!$sourceUsed) {
            throw new InvalidArgumentException(
                "No uncredited quantity remains for this report.",
            );
        }
        if ($choice === "cancel_order") {
            $pdo->prepare(
                "UPDATE orders SET status='cancelled' WHERE id=?",
            )->execute([$orderId]);
            $pdo->prepare(
                "UPDATE order_missing_items SET status='resolved',resolved_at=NOW(),resolved_by=?,resolution_note=?,customer_action='cancel_order' WHERE order_id=? AND status='open'",
            )->execute([$actor, $note, $orderId]);
            $pdo->prepare(
                "UPDATE missing_item_confirmations SET status='expired' WHERE order_id=? AND status='pending'",
            )->execute([$orderId]);
        } else {
            $pdo->prepare(
                "UPDATE order_missing_items SET status='resolved',resolved_at=NOW(),resolved_by=?,resolution_note=?,customer_action=? WHERE id=?",
            )->execute([$actor, $note, $choice, $id]);
        }
    } else {
        throw new InvalidArgumentException("Invalid report action.");
    }
    $pdo->prepare(
        "INSERT INTO order_status_logs(order_id,status_key,message) VALUES (?,'processing',?)",
    )->execute([
        $orderId,
        "Missing-item report #" . $id . ": " . $action . " — " . $note,
    ]);
    $reply = [
        "order_id" => $orderId,
        "report_id" => $id,
        "refund_required" => $action === "apply_customer_resolution",
    ];
    adminOperationSave($pdo, $actor, "missing-item", $key, $hash, $reply);
    $pdo->commit();
    sendResponse(
        true,
        $action === "apply_customer_resolution"
            ? "Resolution recorded. The refund must be issued separately in Returns."
            : "Report action recorded.",
        $reply,
    );
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log("Missing item tool: " . $e->getMessage());
    sendResponse(
        false,
        $e instanceof InvalidArgumentException
            ? $e->getMessage()
            : "Unable to record the report action.",
        null,
        $e instanceof InvalidArgumentException ? 409 : 500,
    );
}
