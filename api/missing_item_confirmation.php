<?php
require_once __DIR__ . "/../app/db.php";
require_once __DIR__ . "/../app/security.php";
require_once __DIR__ . "/../app/admin_finance_tools.php";
header("Content-Type: application/json");
$userId = authenticate($pdo);
try {
    if ($_SERVER["REQUEST_METHOD"] === "GET") {
        $st = $pdo->prepare(
            "SELECT c.id,c.order_id,c.report_id,c.proposed_options,c.status,c.created_at,mi.product_name,mi.qty_missing FROM missing_item_confirmations c JOIN order_missing_items mi ON mi.id=c.report_id JOIN orders o ON o.id=c.order_id WHERE c.user_id=? AND c.status='pending' AND mi.status='open' AND o.status='processing' ORDER BY c.id DESC LIMIT 20",
        );
        $st->execute([$userId]);
        $rows = $st->fetchAll(PDO::FETCH_ASSOC);
        foreach ($rows as &$r) {
            $r["proposed_options"] = json_decode($r["proposed_options"], true);
        }
        sendResponse(true, "Choices loaded.", $rows);
    }
    if ($_SERVER["REQUEST_METHOD"] !== "POST") {
        sendResponse(false, "Method not allowed", null, 405);
    }
    $data = json_decode(file_get_contents("php://input"), true);
    if (!is_array($data)) {
        throw new InvalidArgumentException("Invalid request.");
    }
    $id = adminWholeNumber($data["id"] ?? 0, "Confirmation ID", 1);
    $choice = $data["choice"] ?? "";
    $st = $pdo->prepare(
        "SELECT order_id FROM missing_item_confirmations WHERE id=? AND user_id=?",
    );
    $st->execute([$id, $userId]);
    $orderId = (int) $st->fetchColumn();
    if (!$orderId) {
        throw new InvalidArgumentException("Confirmation not found.");
    }
    $pdo->beginTransaction();
    $st = $pdo->prepare("SELECT status FROM orders WHERE id=? FOR UPDATE");
    $st->execute([$orderId]);
    $status = $st->fetchColumn();
    $st = $pdo->prepare(
        "SELECT * FROM missing_item_confirmations WHERE id=? AND user_id=? FOR UPDATE",
    );
    $st->execute([$id, $userId]);
    $conf = $st->fetch(PDO::FETCH_ASSOC);
    if (
        $conf["status"] === "confirmed" &&
        $conf["customer_choice"] === $choice
    ) {
        $pdo->rollBack();
        sendResponse(true, "Choice already recorded.");
    }
    if (
        $status !== "processing" ||
        $conf["status"] !== "pending" ||
        !in_array(
            $choice,
            json_decode($conf["proposed_options"], true) ?: [],
            true,
        )
    ) {
        throw new InvalidArgumentException(
            "This choice is no longer available.",
        );
    }
    $st = $pdo->prepare(
        "SELECT status FROM order_missing_items WHERE id=? FOR UPDATE",
    );
    $st->execute([$conf["report_id"]]);
    if ($st->fetchColumn() !== "open") {
        throw new InvalidArgumentException("This report is already resolved.");
    }
    $pdo->prepare(
        "UPDATE missing_item_confirmations SET status='confirmed',customer_choice=?,confirmed_at=NOW() WHERE id=?",
    )->execute([$choice, $id]);
    $pdo->prepare(
        "UPDATE order_missing_items SET customer_action=? WHERE id=?",
    )->execute([$choice, $conf["report_id"]]);
    $pdo->prepare(
        "INSERT INTO order_status_logs(order_id,status_key,message) VALUES (?,'processing',?)",
    )->execute([
        $orderId,
        "Customer selected " .
        $choice .
        " for missing-item report #" .
        $conf["report_id"] .
        ". Staff resolution is required.",
    ]);
    $pdo->commit();
    sendResponse(
        true,
        "Your choice is recorded. Staff will complete the resolution and any refund.",
    );
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    sendResponse(
        false,
        $e instanceof InvalidArgumentException
            ? $e->getMessage()
            : "Unable to record your choice.",
        null,
        $e instanceof InvalidArgumentException ? 409 : 500,
    );
}
