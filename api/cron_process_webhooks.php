<?php
require_once __DIR__ . '/../app/http.php';
requireCli();

/**
 * Background worker to process failed/pending webhook events.
 * Run via cron or manual trigger: php cron_process_webhooks.php
 * 
 * This implements the retry mechanism for the DLQ pattern.
 * If webhook processing failed (server crash, timeout, etc.), this cron job
 * will retry processing failed webhook events.
 */

require_once __DIR__ . '/../app/db.php';
require_once __DIR__ . '/../app/order_utils.php';

$heartbeatFile = __DIR__ . '/data/webhook_worker_heartbeat.txt';
$heartbeatDir = dirname($heartbeatFile);
if (!is_dir($heartbeatDir)) {
    @mkdir($heartbeatDir, 0755, true);
}

// Limit number of webhooks per run to avoid timeouts
$limit = 20;

try {
    // 1. Fetch pending or failed webhook events (with retry limit)
    // Retry events that failed less than 5 times
    $stmt = $pdo->prepare("
        SELECT * FROM webhook_events 
        WHERE (status IN ('pending', 'failed') OR (status='processing' AND updated_at<DATE_SUB(NOW(),INTERVAL 5 MINUTE))) 
        AND attempts < 5
        ORDER BY created_at ASC 
        LIMIT ?
    ");
    $stmt->bindValue(1, $limit, PDO::PARAM_INT);
    $stmt->execute();
    $webhooks = $stmt->fetchAll();

    if (empty($webhooks)) {
        @file_put_contents($heartbeatFile,gmdate('c'),LOCK_EX);
        exit;
    }

    foreach ($webhooks as $webhook) {
        $webhookId = $webhook['id'];
        $eventId = $webhook['event_id'];
        $eventType = $webhook['event_type'];
        $payload = json_decode($webhook['payload'], true);

        if (!$payload) {
            logger('error', 'WEBHOOK_WORKER', "Invalid JSON payload for webhook #{$webhookId}");
            continue;
        }

        try {
            // Mark as processing
            $pdo->prepare("UPDATE webhook_events SET status = 'processing' WHERE id = ?")->execute([$webhookId]);

            require_once __DIR__.'/../app/paystack_events.php';
            applyVerifiedPaystackEvent($pdo,$payload);

            // Mark webhook as completed
            $pdo->prepare("UPDATE webhook_events SET status = 'completed', processed_at = NOW() WHERE id = ?")->execute([$webhookId]);
            logger('ok', 'WEBHOOK_WORKER', "Webhook #{$webhookId} ({$eventType}) processed successfully on retry.");

        } catch (Exception $e) {
            if($pdo->inTransaction())$pdo->rollBack();
            // Increment attempts and mark as failed
            $attempts = $webhook['attempts'] + 1;
            $status = ($attempts >= 5) ? 'failed' : 'pending';
            $nextSchedule = date('Y-m-d H:i:s', strtotime("+15 minutes"));

            $upd = $pdo->prepare("UPDATE webhook_events SET status = ?, attempts = ?, error_message = ? WHERE id = ?");
            $upd->execute([$status, $attempts, $e->getMessage(), $webhookId]);
            
            logger('error', 'WEBHOOK_WORKER', "Failed processing webhook #{$webhookId} ({$eventType}) on attempt {$attempts}: " . $e->getMessage());

            if ($status === 'failed') {
                try {
                    require_once __DIR__ . '/../app/notifications.php';
                    $notif = new NotificationService();
                    $notif->logAdminNotification(
                        '⚠ Webhook DLQ Alert – Action Required',
                        "Webhook #{$webhookId} ({$eventType}) failed after 5 retries. Error: " . $e->getMessage() . ". Please check orders and reconcile manually.",
                        'error'
                    );
                } catch (Exception $notifErr) {
                    logger('error', 'WEBHOOK_WORKER', "Failed to send DLQ admin notification: " . $notifErr->getMessage());
                }
            }
        }
    }
} catch (Exception $e) {
    logger('error', 'WEBHOOK_WORKER', "Fatal worker error: " . $e->getMessage());
    exit(1);
}

@file_put_contents($heartbeatFile, gmdate('c') . "\n" . (function_exists('gethostname') ? gethostname() : 'webhook_worker'), LOCK_EX);
