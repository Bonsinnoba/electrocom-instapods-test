<?php
require_once __DIR__ . '/../app/http.php';
requireCli();

/**
 * api/cron_expire_missing_item_confirmations.php
 *
 * missing_item_confirmations rows sit in status='pending' while we wait for
 * a customer to pick replace_item / refund_item / cancel_order / accept_available
 * (see admin_missing_items.php's request_customer_confirmation action, and
 * missing_item_confirmation.php for the customer's own response endpoint).
 * The 'expired' status has existed in the schema/ENUM from day one, but until
 * now nothing ever set it - a case where the customer never responds just sat
 * pending forever with no follow-up.
 *
 * This cron finds confirmations older than EXPIRY_HOURS that are still
 * pending, and for each one:
 *   1. Applies the same order-total adjustment as the customer's own
 *      'accept_available' choice would (see missing_item_confirmation.php) -
 *      reduces/removes the order_item for the missing product and deducts
 *      its value from orders.total_amount, so the customer isn't left owing
 *      for an item that was never fulfilled.
 *   2. Marks missing_item_confirmations.status = 'expired' and mirrors that
 *      onto order_missing_items (status='resolved', customer_action=
 *      'accept_available') so both tables agree, same as every other
 *      resolution path in this codebase.
 *   3. Notifies the customer that their order total was adjusted.
 *   4. Escalates to staff (super/store_manager) that a manual refund still
 *      needs to be processed via the normal refund flow - this cron
 *      deliberately does NOT touch payments/Paystack. admin_refund.php's
 *      refund-legitimacy check requires a confirmed physical return record
 *      before releasing money, which a never-shipped missing item won't
 *      have, and auto-releasing real refunds with no human review is a
 *      business decision this script shouldn't make unilaterally.
 *
 * Run via cron, e.g. every few hours: php cron_expire_missing_item_confirmations.php
 */

require_once __DIR__ . '/../app/db.php';
require_once __DIR__ . '/../app/notifications.php'; // also pulls in security.php (logger(), sanitizeInput())

// How long a confirmation can sit unanswered before we act on it.
const EXPIRY_HOURS = 72;

$output = [];
$output[] = "Starting Missing-Item Confirmation Expiry Scan - " . date('Y-m-d H:i:s');

$expiredCount = 0;
$errorCount = 0;

try {
    $notifier = new NotificationService();

    $findStmt = $pdo->prepare("
        SELECT id
        FROM missing_item_confirmations
        WHERE status = 'pending'
          AND created_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? HOUR)
        ORDER BY id ASC
        LIMIT 200
    ");
    $findStmt->execute([EXPIRY_HOURS]);
    $staleIds = $findStmt->fetchAll(PDO::FETCH_COLUMN);

    $output[] = "Found " . count($staleIds) . " confirmation(s) older than " . EXPIRY_HOURS . "h still pending.";

    foreach ($staleIds as $confId) {
        try {
            $pdo->beginTransaction();

            // Re-check status under lock in case a customer responded (or another
            // run already processed it) between the SELECT above and now.
            $confStmt = $pdo->prepare("SELECT * FROM missing_item_confirmations WHERE id = ? FOR UPDATE");
            $confStmt->execute([$confId]);
            $conf = $confStmt->fetch(PDO::FETCH_ASSOC);
            if (!$conf || $conf['status'] !== 'pending') {
                $pdo->rollBack();
                continue;
            }

            $orderId = (int)$conf['order_id'];
            $orderStmt = $pdo->prepare("SELECT * FROM orders WHERE id = ? FOR UPDATE");
            $orderStmt->execute([$orderId]);
            $order = $orderStmt->fetch(PDO::FETCH_ASSOC);
            if (!$order) {
                throw new Exception("Order {$orderId} not found for confirmation {$confId}");
            }

            $reportStmt = $pdo->prepare("SELECT * FROM order_missing_items WHERE id = ? FOR UPDATE");
            $reportStmt->execute([(int)$conf['report_id']]);
            $report = $reportStmt->fetch(PDO::FETCH_ASSOC);
            if (!$report) {
                throw new Exception("Report {$conf['report_id']} not found for confirmation {$confId}");
            }

            $orderRef = 'ORD-' . $orderId;
            $adjustmentNote = '';
            $deduction = 0.0;

            // --- Same order-total adjustment logic as the customer's own
            //     'accept_available' path in missing_item_confirmation.php ---
            $productId = isset($report['product_id']) ? (int)$report['product_id'] : 0;
            $qtyMissing = max(1, (int)($report['qty_missing'] ?? 1));

            if ($productId > 0) {
                $oiStmt = $pdo->prepare("SELECT quantity, price_at_purchase FROM order_items WHERE order_id = ? AND product_id = ? LIMIT 1");
                $oiStmt->execute([$orderId, $productId]);
                $oi = $oiStmt->fetch(PDO::FETCH_ASSOC);

                if ($oi) {
                    $oldQty = (int)$oi['quantity'];
                    $newQty = max(0, $oldQty - $qtyMissing);
                    $unitPrice = (float)$oi['price_at_purchase'];
                    $deduction = $unitPrice * min($qtyMissing, $oldQty);

                    if ($newQty <= 0) {
                        $pdo->prepare("DELETE FROM order_items WHERE order_id = ? AND product_id = ?")
                            ->execute([$orderId, $productId]);
                    } else {
                        $pdo->prepare("UPDATE order_items SET quantity = ? WHERE order_id = ? AND product_id = ?")
                            ->execute([$newQty, $orderId, $productId]);
                    }

                    $pdo->prepare("UPDATE orders SET total_amount = GREATEST(0, total_amount - ?) WHERE id = ?")
                        ->execute([$deduction, $orderId]);

                    $adjustmentNote = "Order total reduced by GHS " . number_format($deduction, 2) . " for the missing item; refund of that amount still needs manual processing.";
                } else {
                    $adjustmentNote = "Could not auto-adjust order total (no matching order_items row for product {$productId}) - needs manual review.";
                    $errorCount++;
                }
            } else {
                $adjustmentNote = "Could not auto-adjust order total (report has no product_id mapping) - needs manual review.";
                $errorCount++;
            }

            // --- Mark both tables as resolved, mirroring the existing customer/admin paths ---
            $pdo->prepare("
                UPDATE missing_item_confirmations
                SET status = 'expired', confirmed_at = UTC_TIMESTAMP()
                WHERE id = ?
            ")->execute([$confId]);

            $pdo->prepare("
                UPDATE order_missing_items
                SET status = 'resolved',
                    customer_action = 'accept_available',
                    customer_notified_at = COALESCE(customer_notified_at, UTC_TIMESTAMP()),
                    resolved_at = UTC_TIMESTAMP(),
                    resolved_by = NULL,
                    resolution_note = ?
                WHERE id = ?
            ")->execute(['Auto-expired after ' . EXPIRY_HOURS . 'h with no customer response. ' . $adjustmentNote, (int)$conf['report_id']]);

            $logMsg = "Missing-item confirmation {$confId} auto-expired (no customer response within " . EXPIRY_HOURS . "h) on {$orderRef}. {$adjustmentNote}";
            $pdo->prepare("INSERT INTO order_status_logs (order_id, status_key, message) VALUES (?, 'processing', ?)")
                ->execute([$orderId, $logMsg]);

            // --- Notify the customer their order total changed ---
            $custStmt = $pdo->prepare("SELECT email, phone, name FROM users WHERE id = ?");
            $custStmt->execute([(int)$order['user_id']]);
            $cust = $custStmt->fetch(PDO::FETCH_ASSOC) ?: ['email' => '', 'phone' => '', 'name' => 'Customer'];

            if ($deduction > 0) {
                $custMessage = "We didn't hear back about the unavailable item in {$orderRef}, so we've adjusted your order total by GHS " . number_format($deduction, 2) . ". Our team will follow up shortly to process your refund for that amount.";
            } else {
                $custMessage = "We didn't hear back about the unavailable item in {$orderRef}. Our team is reviewing your order manually and will be in touch shortly.";
            }
            $pdo->prepare("INSERT INTO notifications (user_id, title, message, type,audience) VALUES (?, 'Order Update', ?, 'order','customer')")
                ->execute([(int)$order['user_id'], $custMessage]);
            if (!empty($cust['email'])) {
                $notifier->queueNotification('email', $cust['email'], $custMessage, "Update on your order {$orderRef}");
            }

            // --- Escalate to staff: a real refund still has to be processed by hand ---
            $staffMessage = "Missing-item case for {$orderRef} auto-expired with no customer response. {$adjustmentNote} Please process the refund via the normal refund flow.";
            $staffStmt = $pdo->query("SELECT id FROM users WHERE role IN ('super','store_manager') AND status = 'active'");
            $staffIds = $staffStmt->fetchAll(PDO::FETCH_COLUMN) ?: [];
            if (!empty($staffIds)) {
                $staffNotif = $pdo->prepare("INSERT INTO notifications (user_id, title, message, type,audience,recipient_role) VALUES (?, 'Refund Needed: Missing-Item Confirmation Expired', ?, 'system','staff',(SELECT role FROM users WHERE id=?))");
                foreach ($staffIds as $sid) {
                    $staffNotif->execute([(int)$sid, $staffMessage,(int)$sid]);
                }
            }

            logger('info', 'MISSING_ITEMS', $logMsg);
            $pdo->commit();
            $expiredCount++;
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            $errorCount++;
            $output[] = "Failed to process confirmation {$confId}: " . $e->getMessage();
            error_log("cron_expire_missing_item_confirmations error (conf {$confId}): " . $e->getMessage());
        }
    }

    $output[] = "Expired {$expiredCount} confirmation(s). {$errorCount} error/manual-review case(s).";
} catch (Throwable $e) {
    $output[] = "Fatal error during scan: " . $e->getMessage();
    error_log("cron_expire_missing_item_confirmations fatal error: " . $e->getMessage());
}

$output[] = "Finished execution - " . date('Y-m-d H:i:s');

if (php_sapi_name() !== 'cli') {
    echo "<pre>" . implode("\n", $output) . "</pre>";
} else {
    echo implode("\n", $output) . "\n";
}
