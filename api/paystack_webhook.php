<?php
/**
 * Paystack Webhook Handler
 * This script handles asynchronous notifications from Paystack.
 * It does NOT require user authentication via session/cookie.
 * 
 * Implements DLQ pattern: Store webhook first, then process.
 * Prevents webhook silent death if server crashes during processing.
 */

require_once __DIR__ . '/../app/db.php';
require_once __DIR__ . '/../app/security.php';
require_once __DIR__ . '/../app/order_utils.php';

// Disable error reporting for cleaner output to Paystack
error_reporting(0);

// Only allow POST requests
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    exit;
}

// 1. Validate Paystack Signature
$secretKey = $config['PAYSTACK_SECRET'] ?? "";

if (!$secretKey) {
    logger('error', 'WEBHOOK', "Paystack Secret Key is missing in .env.php");
    exit;
}

$input = file_get_contents("php://input");
$paystackSignature = $_SERVER['HTTP_X_PAYSTACK_SIGNATURE'] ?? '';

require_once __DIR__.'/../app/paystack_webhook_security.php';
if (!validPaystackWebhook($input,$_SERVER['HTTP_PAYSTACK_SIGNATURE']??'',$paystackSignature,$secretKey,(string)(getenv('PAYSTACK_WEBHOOK_SECRET')?:''))) {
    logger('warning', 'WEBHOOK', "Invalid Paystack signature received.");
    http_response_code(401);
    exit;
}

// 2. Parse Event Data
$event = json_decode($input, true);

if (!$event || !isset($event['event'])) {
    exit;
}

$eventType = $event['event'];
$eventId = (string)($event['id'] ?? hash('sha256',$input));

// 3. Store webhook in DLQ table first (idempotency by event_id)
try {
    $pdo->beginTransaction();
    
    // Check if already processed
    $checkStmt = $pdo->prepare("SELECT id, status FROM webhook_events WHERE event_id = ? LIMIT 1");
    $checkStmt->execute([$eventId]);
    $existing = $checkStmt->fetch(PDO::FETCH_ASSOC);
    
    if ($existing) {
        if ($existing['status'] === 'completed') {
            $pdo->rollBack();
            logger('ok', 'WEBHOOK', "Event {$eventId} already completed - skipping.");
            http_response_code(200);
            exit;
        }
        // If failed or pending, update payload and retry
        $updateStmt = $pdo->prepare("UPDATE webhook_events SET payload = ?, status = 'pending', attempts = 0, error_message = NULL WHERE id = ?");
        $updateStmt->execute([json_encode($event), $existing['id']]);
        $webhookEventId = $existing['id'];
    } else {
        // Insert new webhook event
        $insertStmt = $pdo->prepare("INSERT INTO webhook_events (event_type, event_id, payload, status) VALUES (?, ?, ?, 'pending')");
        $insertStmt->execute([$eventType, $eventId, json_encode($event)]);
        $webhookEventId = $pdo->lastInsertId();
    }
    
    $pdo->commit();
} catch (Exception $e) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    logger('error', 'WEBHOOK', "Failed to store webhook event: " . $e->getMessage());
    http_response_code(500);
    exit;
}

// 4. Acknowledge receipt early (Paystack expects 200)
http_response_code(200);

// 5. Process the webhook (can fail safely since it's stored)
try {
    // Mark as processing
    $pdo->prepare("UPDATE webhook_events SET status = 'processing' WHERE id = ?")->execute([$webhookEventId]);

    require_once __DIR__.'/../app/paystack_events.php';
    applyVerifiedPaystackEvent($pdo,$event);

    // Mark webhook as completed
    $pdo->prepare("UPDATE webhook_events SET status = 'completed', processed_at = NOW() WHERE id = ?")->execute([$webhookEventId]);
    logger('ok', 'WEBHOOK', "Webhook event {$eventId} processed successfully.");

} catch (Exception $e) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    
    // Mark webhook as failed and increment attempts
    $attemptsStmt = $pdo->prepare("UPDATE webhook_events SET status = 'failed', attempts = attempts + 1, error_message = ? WHERE id = ?");
    $attemptsStmt->execute([$e->getMessage(), $webhookEventId]);
    
    logger('error', 'WEBHOOK', "Webhook processing failed for event {$eventId}: " . $e->getMessage());
}

exit;

