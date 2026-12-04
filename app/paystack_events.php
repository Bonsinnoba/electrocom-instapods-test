<?php
require_once __DIR__ . "/order_utils.php";
/** The synchronous handler and retry worker must use the same financial rules. */
function assertPaidGhsAmount(array $data, float $expectedTotal): void
{
    $amount = $data["amount"] ?? null;
    if (
        ($data["status"] ?? "") !== "success" ||
        strtoupper((string) ($data["currency"] ?? "")) !== "GHS" ||
        (!is_int($amount) && !(is_string($amount) && ctype_digit($amount))) ||
        (int) $amount !== (int) round($expectedTotal * 100)
    ) {
        throw new RuntimeException(
            "Payment status, currency or amount does not match this order.",
        );
    }
}
function applyVerifiedPaystackEvent(PDO $pdo, array $event): void
{
    $config = $GLOBALS["config"] ?? [];
    $newStatus = null;
    // ─── charge.success ──────────────────────────────────────────────────────────
    if ($event["event"] === "charge.success") {
        $data = $event["data"];
        $reference = $data["reference"];
        if (str_starts_with((string)$reference,'ec-shortage-')) {
            require_once __DIR__.'/picking_workflow.php';require_once __DIR__.'/shortage_workflow.php';
            pickingLock($pdo);
            try { shortageVerifyPayment($pdo,(string)$reference,$data);pickingScheduleLocked($pdo);$pdo->commit(); }
            catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();throw $e;}
            return;
        }
        $customerEmail = $data["customer"]["email"] ?? "";
        // Find user by email (as fallback) or metadata if we sent user_id in payload
        $userId = $data["metadata"]["user_id"] ?? null;
        if (!$userId) {
            $stmt = $pdo->prepare("SELECT id FROM users WHERE email = ?");
            $stmt->execute([$customerEmail]);
            $userId = $stmt->fetchColumn();
        }

        if (!$userId) {
            throw new Exception(
                "Could not find user for email: $customerEmail (Ref: $reference)",
            );
        }

        // Check if reference already processed
        $stmt = $pdo->prepare(
            "SELECT id,user_id, status, total_amount FROM orders WHERE payment_reference = ?",
        );
        $stmt->execute([$reference]);
        $order = $stmt->fetch(PDO::FETCH_ASSOC);

        if ($order) {
            $topup=$pdo->prepare("SELECT COALESCE(SUM(t.amount_cents),0) FROM picking_topups t JOIN picking_shortages s ON s.id=t.shortage_id WHERE s.order_id=? AND t.status='verified'");$topup->execute([$order['id']]);
            assertPaidGhsAmount($data, (float)$order['total_amount']-(int)$topup->fetchColumn()/100);
            if ((int) $order["user_id"] !== (int) $userId) {
                throw new RuntimeException(
                    "Payment account does not match this order.",
                );
            }
            if (in_array($order["status"], ["cancelled", "refunded"], true)) {
                throw new RuntimeException(
                    "A closed order payment requires manual reconciliation.",
                );
            }
            if (
                $order["status"] === "pending" &&
                !completeOrder($order["id"], $pdo)
            ) {
                throw new RuntimeException(
                    "Paid order could not be completed.",
                );
            }
            logger(
                "ok",
                "WEBHOOK",
                "Order #{$order["id"]} completed via webhook.",
            );
        } else {
            // Handle other payment types if necessary in the future
        }
    }

    // ─── Refund lifecycle events ──────────────────────────────────────────────────
    $newStatus = match ($event["event"]) {
        "refund.processed" => "processed",
        "refund.failed" => "failed",
        "refund.pending" => "pending",
        default => null,
    };

    if ($newStatus !== null) {
        $data = $event["data"] ?? [];

        // Paystack puts the refund object inside data.
        // The refund id can appear as data.id or data.refund.id depending on event version.
        $paystackRefundId =
            (string) ($data["id"] ?? ($data["refund"]["id"] ?? ""));
        $paystackTxRef =
            $data["transaction"]["reference"] ?? ($data["reference"] ?? "");
        $amountGhs = isset($data["amount"])
            ? round((int) $data["amount"] / 100, 2)
            : null;

        if (empty($paystackRefundId) && empty($paystackTxRef)) {
            throw new Exception(
                "Refund event '{$event["event"]}' received with no identifiable reference.",
            );
        }

        // Find the matching row in our refunds table.
        // Primary lookup: by gateway_ref (the Paystack refund ID we stored at issue time).
        // Fallback: by matching the order's payment_reference (transaction ref).
        $refundRow = null;

        if ($paystackRefundId !== "") {
            $stmt = $pdo->prepare(
                "SELECT id, order_id, status, amount FROM refunds WHERE gateway_ref = ? LIMIT 1",
            );
            $stmt->execute([$paystackRefundId]);
            $refundRow = $stmt->fetch(PDO::FETCH_ASSOC);
        }

        if (!$refundRow && !empty($data["reference"])) {
            $stmt = $pdo->prepare(
                "SELECT id,order_id,status,amount FROM refunds WHERE gateway_request_ref=? AND method='paystack' LIMIT 1",
            );
            $stmt->execute([(string) $data["reference"]]);
            $refundRow = $stmt->fetch(PDO::FETCH_ASSOC);
        }

        if (!$refundRow) {
            throw new Exception(
                "No matching refund row for event '{$event["event"]}' (gateway_ref={$paystackRefundId}, tx_ref={$paystackTxRef}).",
            );
        }

        $pdo->beginTransaction();
        $lock = $pdo->prepare("SELECT id FROM orders WHERE id=? FOR UPDATE");
        $lock->execute([$refundRow["order_id"]]);
        $lock = $pdo->prepare(
            "SELECT id,order_id,status,amount FROM refunds WHERE id=? FOR UPDATE",
        );
        $lock->execute([$refundRow["id"]]);
        $refundRow = $lock->fetch(PDO::FETCH_ASSOC);
        if (
            $amountGhs !== null &&
            abs((float) $refundRow["amount"] - $amountGhs) > 0.001
        ) {
            throw new Exception(
                "Refund event amount does not match the recorded request.",
            );
        }
        if (
            isset($data["currency"]) &&
            strtoupper($data["currency"]) !== "GHS"
        ) {
            throw new Exception("Refund currency mismatch.");
        }
        if (
            in_array($refundRow["status"], ["processed", "failed"], true) &&
            $newStatus !== $refundRow["status"]
        ) {
            throw new Exception(
                "A completed refund requires manual reconciliation before a status reversal.",
            );
        }
        // Only update if the status is actually changing (avoid redundant writes).
        if ($refundRow["status"] === $newStatus) {
            $pdo->commit();
            logger(
                "ok",
                "WEBHOOK_REFUND",
                "Refund #{$refundRow["id"]} already in status '{$newStatus}' — skipping.",
            );
        } else {
            $processedAt =
                $newStatus === "processed" ? date("Y-m-d H:i:s") : null;

            $upd = $pdo->prepare('
                UPDATE refunds
                SET status       = ?,
                    processed_at = COALESCE(processed_at, ?)
                WHERE id = ?
            ');
            $upd->execute([$newStatus, $processedAt, $refundRow["id"]]);
            $pdo->commit();

            $logMsg = "Refund #{$refundRow["id"]} on ORD-{$refundRow["order_id"]} → status '{$newStatus}'";
            if ($amountGhs !== null) {
                $logMsg .= " (GHS {$amountGhs})";
            }
            if ($newStatus === "failed") {
                $logMsg .=
                    ". Amount returned to merchant Paystack balance — manual cash refund may be needed.";
            }

            logger("ok", "WEBHOOK_REFUND", $logMsg);

            // ── If the refund failed, notify the customer and flag admins ────────────
            if ($newStatus === "failed") {
                try {
                    require_once dirname(__DIR__) .
                        "/api/email/EmailEngine.php";
                    require_once __DIR__ . "/notifications.php";
                    $config = $GLOBALS["config"];

                    // Fetch customer details via the order
                    $custStmt = $pdo->prepare('
                        SELECT u.email, u.name AS customer_name,
                               o.id AS order_id, o.payment_method,
                               r.amount AS refund_amount
                        FROM refunds r
                        JOIN orders o ON o.id = r.order_id
                        JOIN users u  ON u.id = o.user_id
                        WHERE r.id = ?
                        LIMIT 1
                    ');
                    $custStmt->execute([$refundRow["id"]]);
                    $custRow = $custStmt->fetch(PDO::FETCH_ASSOC);

                    if ($custRow && !empty($custRow["email"])) {
                        // Map payment_method to a human-readable label
                        $methodLabel = match (
                            strtolower(
                                (string) ($custRow["payment_method"] ?? ""),
                            )
                        ) {
                            "paystack", "card" => "your card via Paystack",
                            "momo" => "Mobile Money (MoMo)",
                            "cash" => "cash",
                            default => "your original payment method",
                        };

                        $engine = new EmailEngine($pdo, $config);
                        $engine->queueTemplate(
                            $custRow["email"],
                            "refund_failed",
                            [
                                "customer_name" =>
                                    $custRow["customer_name"] ??
                                    "Valued Customer",
                                "order_id" => $custRow["order_id"],
                                "amount" => number_format(
                                    (float) ($custRow["refund_amount"] ??
                                        ($amountGhs ?? 0)),
                                    2,
                                ),
                                "original_method" => $methodLabel,
                                "support_email" => $config["MAIL_FROM"] ?? "",
                                "store_url" => $config["APP_URL"] ?? "",
                            ],
                        );

                        logger(
                            "ok",
                            "WEBHOOK_REFUND",
                            "Refund-failed email queued for {$custRow["email"]} (ORD-{$custRow["order_id"]}).",
                        );

                        // Push in-app alert to all admins/super users
                        $notif = new NotificationService();
                        $notif->logAdminNotification(
                            "⚠ Refund Failed – Action Required",
                            "Refund #{$refundRow["id"]} of GHS " .
                                number_format(
                                    (float) ($custRow["refund_amount"] ??
                                        ($amountGhs ?? 0)),
                                    2,
                                ) .
                                " on ORD-{$custRow["order_id"]} was rejected by the payment network (e.g. prepaid card). " .
                                "The customer ({$custRow["email"]}) has been notified. Please arrange a manual refund.",
                            "error",
                        );
                    }
                } catch (Throwable $emailErr) {
                    logger(
                        "error",
                        "WEBHOOK_REFUND",
                        "Failed to send refund-failed notification: " .
                            $emailErr->getMessage(),
                    );
                }
            }
        }
    }
}
