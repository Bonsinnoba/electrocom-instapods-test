<?php
require_once __DIR__ . "/../app/db.php";
require_once __DIR__ . "/../app/security.php";
require_once __DIR__ . "/../app/admin_finance_tools.php";
header("Content-Type: application/json");
$actor = requireRole(["super", "store_manager"], $pdo);
try {
    if ($_SERVER["REQUEST_METHOD"] !== "POST") {
        sendResponse(false, "Method not allowed", null, 405);
    }
    $data = json_decode(file_get_contents("php://input"), true);
    if (!is_array($data)) {
        throw new InvalidArgumentException("Invalid request.");
    }
    $key = adminOperationKey($data);
    $hash = hash("sha256", json_encode($data));
    $shiftId = adminWholeNumber($data["shift_id"] ?? 0, "Shift ID", 1);
    $amount = adminMoney($data["amount"] ?? null) / 100;
    $type = $data["movement_type"] ?? "";
    $reason = trim((string) ($data["reason"] ?? ""));
    if (
        !in_array($type, ["in", "out"], true) ||
        strlen($reason) < 5 ||
        strlen($reason) > 500
    ) {
        throw new InvalidArgumentException(
            "Choose cash in/out and provide a clear reason.",
        );
    }
    $pdo->beginTransaction();
    $st = $pdo->prepare(
        "SELECT * FROM pos_shifts WHERE id=? AND cashier_id=? AND status='open' FOR UPDATE",
    );
    $st->execute([$shiftId, $actor]);
    $shift = $st->fetch(PDO::FETCH_ASSOC);
    if (!$shift) {
        throw new InvalidArgumentException("An open cash shift is required.");
    }
    if (
        $reply = adminOperationReplay(
            $pdo,
            $actor,
            "cash-movement",
            $key,
            $hash,
        )
    ) {
        $pdo->rollBack();
        sendResponse(true, "Cash movement already recorded.", $reply);
    }
    if (
        $type === "out" &&
        $amount > adminShiftSummary($pdo, $shift)["expected_cash"]
    ) {
        throw new InvalidArgumentException(
            "Cash out exceeds recorded drawer funds.",
        );
    }
    $pdo->prepare(
        'INSERT INTO pos_ledger(cashier_id,shift_id,transaction_type,payment_method,amount,reference_key,note) VALUES (?,?,?,\'cash\',?,?,?)',
    )->execute([
        $actor,
        $shiftId,
        $type === "in" ? "cash_in" : "cash_out",
        $amount,
        "cash-" . $key,
        $reason,
    ]);
    $reply = ["id" => (int) $pdo->lastInsertId()];
    adminOperationSave($pdo, $actor, "cash-movement", $key, $hash, $reply);
    $pdo->commit();
    sendResponse(true, "Cash movement recorded.", $reply);
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    sendResponse(
        false,
        $e instanceof InvalidArgumentException
            ? $e->getMessage()
            : "Unable to record cash movement.",
        null,
        $e instanceof InvalidArgumentException ? 409 : 500,
    );
}
