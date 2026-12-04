<?php
require_once __DIR__ . "/../app/db.php";
require_once __DIR__ . "/../app/security.php";
require_once __DIR__ . "/../app/admin_finance_tools.php";
header("Content-Type: application/json");
$actor = requireRole(["super", "store_manager"], $pdo);
try {
    if (
        $_SERVER["REQUEST_METHOD"] !== "GET" &&
        $_SERVER["REQUEST_METHOD"] !== "POST"
    ) {
        sendResponse(false, "Method not allowed", null, 405);
    }
    if ($_SERVER["REQUEST_METHOD"] === "GET") {
        $id = adminOrderId($_GET["order_id"] ?? "");
        $st = $pdo->prepare("SELECT * FROM orders WHERE id=?");
        $st->execute([$id]);
        $order = $st->fetch(PDO::FETCH_ASSOC);
        if (!$order) {
            sendResponse(false, "Order not found.", null, 404);
        }
        $st = $pdo->prepare(
            "SELECT id,amount,method,status,gateway_ref,gateway_request_ref,note,created_at,processed_at FROM refunds WHERE order_id=? ORDER BY id DESC",
        );
        $st->execute([$id]);
        $history = $st->fetchAll(PDO::FETCH_ASSOC);
        sendResponse(
            true,
            "Refund details loaded.",
            ["order" => $order, "history" => $history] +
                adminRefundQuote($pdo, $order),
        );
    }
    $data = json_decode(file_get_contents("php://input"), true);
    if (!is_array($data)) {
        throw new InvalidArgumentException("Invalid request.");
    }
    if (($data["action"] ?? "") === "reconcile") {
        $rid = adminWholeNumber($data["refund_id"] ?? 0, "Refund ID", 1);
        $st = $pdo->prepare("SELECT * FROM refunds WHERE id=?");
        $st->execute([$rid]);
        $refund = $st->fetch(PDO::FETCH_ASSOC);
        if (!$refund || $refund["method"] !== "paystack") {
            throw new InvalidArgumentException("Gateway refund not found.");
        }
        if ($refund["status"] !== "pending") {
            sendResponse(true, "Refund status is already final.", [
                "status" => $refund["status"],
            ]);
        }
        if (
            !ctype_digit((string) $refund["gateway_ref"]) ||
            !($config["PAYSTACK_SECRET"] ?? "")
        ) {
            throw new InvalidArgumentException(
                "Gateway acceptance is unconfirmed. Reconcile the displayed request reference in Paystack; do not submit another payout.",
            );
        }
        $ch = curl_init(
            "https://api.paystack.co/refund/" .
                rawurlencode($refund["gateway_ref"]),
        );
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HTTPHEADER => [
                "Authorization: Bearer " . $config["PAYSTACK_SECRET"],
            ],
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_TIMEOUT => 30,
        ]);
        $raw = curl_exec($ch);
        curl_close($ch);
        $result = json_decode($raw ?: "", true);
        $remote = $result["data"] ?? [];
        if (
            !($result["status"] ?? false) ||
            (string) ($remote["id"] ?? "") !==
                (string) $refund["gateway_ref"] ||
            strtoupper($remote["currency"] ?? "") !== "GHS" ||
            (int) ($remote["amount"] ?? -1) !==
                (int) round((float) $refund["amount"] * 100)
        ) {
            throw new InvalidArgumentException(
                "The gateway response could not be matched to this refund. Its balance remains reserved.",
            );
        }
        $state = in_array(
            $remote["status"] ?? "",
            ["processed", "failed"],
            true,
        )
            ? $remote["status"]
            : "pending";
        $pdo->beginTransaction();
        $st = $pdo->prepare("SELECT id FROM orders WHERE id=? FOR UPDATE");
        $st->execute([$refund["order_id"]]);
        $pdo->prepare(
            "UPDATE refunds SET status=?,processed_at=? WHERE id=? AND status='pending'",
        )->execute([
            $state,
            $state === "processed" ? gmdate("Y-m-d H:i:s") : null,
            $rid,
        ]);
        $pdo->commit();
        sendResponse(true, "Gateway status checked.", ["status" => $state]);
    }
    $id = adminOrderId($data["order_id"] ?? "");
    $key = adminOperationKey($data);
    $hash = hash("sha256", json_encode($data));
    $cents = adminMoney($data["amount"] ?? null);
    $method = $data["method"] ?? "";
    if (!in_array($method, ["cash", "paystack"], true)) {
        throw new InvalidArgumentException(
            "Use cash or the original Paystack payment. Loyalty points are not a cash wallet.",
        );
    }
    $note = trim((string) ($data["note"] ?? ""));
    if (strlen($note) < 5 || strlen($note) > 500) {
        throw new InvalidArgumentException(
            "Provide a refund reason (5–500 characters).",
        );
    }
    $pdo->beginTransaction();
    $st = $pdo->prepare("SELECT * FROM orders WHERE id=? FOR UPDATE");
    $st->execute([$id]);
    $order = $st->fetch(PDO::FETCH_ASSOC);
    if (!$order) {
        throw new InvalidArgumentException("Order not found.");
    }
    if(strtolower($order['payment_method']??'')==='simulation')throw new InvalidArgumentException('Simulation orders have no received funds. A real payout cannot be recorded for this order.');
    $st = $pdo->prepare("SELECT * FROM refunds WHERE request_key=?");
    $st->execute([$key]);
    $previous = $st->fetch(PDO::FETCH_ASSOC);
    if ($previous) {
        if (
            (int) $previous["approved_by"] !== $actor ||
            !hash_equals($previous["request_hash"], $hash)
        ) {
            throw new InvalidArgumentException(
                "This key belongs to another refund request.",
            );
        }
        $pdo->rollBack();
        sendResponse(true, "Refund already recorded.", [
            "refund_id" => (int) $previous["id"],
            "status" => $previous["status"],
            "amount" => (float) $previous["amount"],
        ]);
    }
    $st = $pdo->prepare(
        "SELECT COUNT(*) FROM refunds WHERE order_id=? AND status='pending'",
    );
    $st->execute([$id]);
    if ((int) $st->fetchColumn() > 0) {
        throw new InvalidArgumentException(
            "A refund is already pending for this order. Reconcile it before creating another payout.",
        );
    }
    $quote = adminRefundQuote($pdo, $order);
    if ($cents > (int) round($quote["refundable"] * 100)) {
        throw new InvalidArgumentException(
            "Refund exceeds the confirmed, unrefunded return value. Refresh the balance.",
        );
    }
    if ($order["status"] === "pending") {
        throw new InvalidArgumentException("Unpaid orders cannot be refunded.");
    }
    $shift = null;
    if ($method === "cash") {
        $st = $pdo->prepare(
            "SELECT * FROM pos_shifts WHERE cashier_id=? AND status='open' ORDER BY id DESC LIMIT 1 FOR UPDATE",
        );
        $st->execute([$actor]);
        $shift = $st->fetch(PDO::FETCH_ASSOC);
        if (!$shift) {
            throw new InvalidArgumentException(
                "Open your cash shift before recording a cash refund.",
            );
        }
        if (
            $cents >
            (int) round(adminShiftSummary($pdo, $shift)["expected_cash"] * 100)
        ) {
            throw new InvalidArgumentException(
                "The cash drawer has insufficient recorded funds for this payout.",
            );
        }
    }
    if (
        $method === "paystack" &&
        (!($config["PAYSTACK_SECRET"] ?? "") ||
            !($order["payment_reference"] ?? "") ||
            !in_array(
                strtolower($order["payment_method"] ?? ""),
                ["paystack", "card", "mobile_money", "momo"],
                true,
            ))
    ) {
        throw new InvalidArgumentException(
            "An original Paystack transaction is required for a gateway refund.",
        );
    }
    if ($method === 'paystack') {
        $q=$pdo->prepare("SELECT COALESCE(SUM(t.amount_cents),0) FROM picking_topups t JOIN picking_shortages s ON s.id=t.shortage_id WHERE s.order_id=? AND t.status='verified'");$q->execute([$id]);$originalCents=(int)round($order['total_amount']*100)-(int)$q->fetchColumn();
        $q=$pdo->prepare("SELECT COALESCE(SUM(amount),0) FROM refunds WHERE order_id=? AND method='paystack' AND status!='failed'");$q->execute([$id]);
        if($cents>$originalCents-(int)round($q->fetchColumn()*100))throw new InvalidArgumentException('This refund exceeds the remaining original gateway payment. Additional top-up payments need a separate provider refund review or a recorded cash payout.');
    }
    $reference = "ec-refund-" . bin2hex(random_bytes(16));
    $status = $method === "cash" ? "processed" : "pending";
    $amount = $cents / 100;
    $pdo->prepare(
        "INSERT INTO refunds(order_id,amount,method,status,approved_by,note,request_key,request_hash,gateway_request_ref,processed_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
    )->execute([
        $id,
        $amount,
        $method,
        $status,
        $actor,
        $note,
        $key,
        $hash,
        $reference,
        $status === "processed" ? gmdate("Y-m-d H:i:s") : null,
    ]);
    $refundId = (int) $pdo->lastInsertId();
    if ($method === "cash") {
        $pdo->prepare(
            "INSERT INTO pos_ledger(cashier_id,shift_id,order_id,transaction_type,payment_method,amount,reference_key,note) VALUES (?,?,?,'refund','cash',?,?,?)",
        )->execute([
            $actor,
            $shift["id"],
            $id,
            $amount,
            "refund-" . $refundId,
            $note,
        ]);
    }
    $pdo->commit();
    if ($method === "paystack") {
        // Persist the pending refund before making the external call. An uncertain outcome reserves its balance and is never resent automatically.
        $ch = curl_init("https://api.paystack.co/refund");
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => json_encode([
                "transaction" => $order["payment_reference"],
                "amount" => $cents,
                "currency" => "GHS",
                "reference" => $reference,
                "merchant_note" => $note,
            ]),
            CURLOPT_HTTPHEADER => [
                "Authorization: Bearer " . $config["PAYSTACK_SECRET"],
                "Content-Type: application/json",
            ],
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_TIMEOUT => 30,
        ]);
        $raw = curl_exec($ch);
        $http = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $curlError = curl_error($ch);
        curl_close($ch);
        $result = json_decode($raw ?: "", true);
        if (
            !$curlError &&
            ($result["status"] ?? false) &&
            isset($result["data"]["id"])
        ) {
            $pdo->prepare(
                "UPDATE refunds SET gateway_ref=? WHERE id=?",
            )->execute([(string) $result["data"]["id"], $refundId]);
        } elseif (
            !$curlError &&
            in_array($http, [400, 401, 403, 404, 422], true) &&
            is_array($result) &&
            ($result["status"] ?? null) === false
        ) {
            $pdo->prepare(
                "UPDATE refunds SET status='failed' WHERE id=? AND status='pending'",
            )->execute([$refundId]);
            $status = "failed";
        }
    }
    sendResponse(
        true,
        $status === "pending"
            ? "Refund recorded; awaiting gateway confirmation. Do not create another refund while it is pending."
            : ($status === "failed"
                ? "Gateway rejected the refund. Review its history before a new request."
                : "Cash payout recorded."),
        ["refund_id" => $refundId, "status" => $status, "amount" => $amount],
    );
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log("Refund tool: " . $e->getMessage());
    sendResponse(
        false,
        $e instanceof InvalidArgumentException
            ? $e->getMessage()
            : "Unable to finish this request. Refresh refund history before retrying.",
        null,
        $e instanceof InvalidArgumentException ? 409 : 500,
    );
}
