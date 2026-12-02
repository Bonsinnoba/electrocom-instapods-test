<?php
require_once __DIR__ . "/../app/db.php";
require_once __DIR__ . "/../app/security.php";
require_once __DIR__ . "/../app/admin_finance_tools.php";
header("Content-Type: application/json");
$actor = requireRole(["super", "store_manager"], $pdo);
try {
    if ($_SERVER["REQUEST_METHOD"] === "GET") {
        $st = $pdo->prepare(
            "SELECT * FROM pos_shifts WHERE cashier_id=? ORDER BY id DESC LIMIT 1",
        );
        $st->execute([$actor]);
        $shift = $st->fetch(PDO::FETCH_ASSOC) ?: null;
        sendResponse(true, "Shift loaded.", [
            "shift" => $shift,
            "summary" => $shift ? adminShiftSummary($pdo, $shift) : null,
        ]);
    }
    if ($_SERVER["REQUEST_METHOD"] !== "POST") {
        sendResponse(false, "Method not allowed", null, 405);
    }
    $data = json_decode(file_get_contents("php://input"), true);
    if (!is_array($data)) {
        throw new InvalidArgumentException("Invalid request.");
    }
    $key = adminOperationKey($data);
    $hash = hash("sha256", json_encode($data));
    $action = $data["action"] ?? "";
    $pdo->beginTransaction();
    $st = $pdo->prepare("SELECT id FROM users WHERE id=? FOR UPDATE");
    $st->execute([$actor]);
    if ($reply = adminOperationReplay($pdo, $actor, "shift", $key, $hash)) {
        $pdo->rollBack();
        sendResponse(true, "Shift action already recorded.", $reply);
    }
    $st = $pdo->prepare(
        "SELECT * FROM pos_shifts WHERE cashier_id=? AND status='open' ORDER BY id DESC LIMIT 1 FOR UPDATE",
    );
    $st->execute([$actor]);
    $shift = $st->fetch(PDO::FETCH_ASSOC);
    if ($action === "open") {
        if ($shift) {
            throw new InvalidArgumentException(
                "A shift is already open. Refresh its status.",
            );
        }
        $opening =
            adminMoney($data["opening_cash"] ?? null, "Opening cash", true) /
            100;
        $pdo->prepare(
            "INSERT INTO pos_shifts(cashier_id,opened_at,opening_cash,status) VALUES (?,NOW(),?,'open')",
        )->execute([$actor, $opening]);
        $reply = ["shift_id" => (int) $pdo->lastInsertId()];
    } elseif ($action === "close") {
        if (!$shift || (int) ($data["shift_id"] ?? 0) !== (int) $shift["id"]) {
            throw new InvalidArgumentException(
                "This cash shift is no longer open.",
            );
        }
        $closing =
            adminMoney($data["closing_cash"] ?? null, "Closing cash", true) /
            100;
        $summary = adminShiftSummary($pdo, $shift);
        $pdo->prepare(
            "UPDATE pos_shifts SET closing_cash=?,closed_at=NOW(),status='closed' WHERE id=?",
        )->execute([$closing, $shift["id"]]);
        $reply = [
            "shift_id" => (int) $shift["id"],
            "expected_cash" => $summary["expected_cash"],
            "closing_cash" => $closing,
            "variance" => round($closing - $summary["expected_cash"], 2),
        ];
    } else {
        throw new InvalidArgumentException("Invalid shift action.");
    }
    adminOperationSave($pdo, $actor, "shift", $key, $hash, $reply);
    $pdo->commit();
    sendResponse(true, "Shift action recorded.", $reply);
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    sendResponse(
        false,
        $e instanceof InvalidArgumentException
            ? $e->getMessage()
            : "Unable to record shift action.",
        null,
        $e instanceof InvalidArgumentException ? 409 : 500,
    );
}
