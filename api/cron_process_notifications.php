<?php
require_once __DIR__ . "/../app/http.php";
requireCli();

/**
 * Background worker to process the notification queue.
 * Run via cron or manual trigger: php cron_process_notifications.php
 */

require_once __DIR__ . "/../app/db.php";
require_once __DIR__ . "/../app/notifications.php";
require_once __DIR__ . "/../app/admin_broadcast_workflow.php";
require_once __DIR__ . "/../app/shortage_outreach.php";

ensure_notification_queue_table($pdo);
if (
    (int) $pdo
        ->query("SELECT GET_LOCK('electrocom_notification_worker',0)")
        ->fetchColumn() !== 1
) {
    exit();
}
$notifier = new NotificationService();
$config = $notifier->config;

$heartbeatFile = __DIR__ . "/data/queue_worker_heartbeat.txt";
$heartbeatDir = dirname($heartbeatFile);
if (!is_dir($heartbeatDir)) {
    @mkdir($heartbeatDir, 0755, true);
}

// Select only configured channels so paused email cannot starve SMS (or vice versa).
$channels=[];
if(filter_var($config['EMAIL_SMTP_ENABLED']??true,FILTER_VALIDATE_BOOLEAN) && !empty($config['SMTP_HOST']))$channels[]="'email'";
if(!empty($config['SMS_CLIENT_ID']) && !empty($config['SMS_CLIENT_SECRET']))$channels[]="'sms'";
$channelFilter=$channels ? 'type IN ('.implode(',',$channels).')' : '1=0';
// Limit number of messages per run to avoid timeouts
$limit = 50;

try {
    // 1. Fetch pending notifications
    $stmt = $pdo->prepare(
        "SELECT * FROM notification_queue WHERE status = 'pending' AND scheduled_at <= NOW() AND $channelFilter ORDER BY created_at ASC LIMIT ?",
    );
    $stmt->bindValue(1, $limit, PDO::PARAM_INT);
    $stmt->execute();
    $queue = $stmt->fetchAll();

    if (empty($queue)) {
        @file_put_contents(
            $heartbeatFile,
            gmdate("c") . "\n" . gethostname(),
            LOCK_EX,
        );
        $pdo->query("SELECT RELEASE_LOCK('electrocom_notification_worker')");
        exit();
    }

    foreach ($queue as $item) {
        // Missing configuration is a pause, not a delivery attempt or recipient failure.
        if (($item['type']==='email' && (!filter_var($config['EMAIL_SMTP_ENABLED']??true,FILTER_VALIDATE_BOOLEAN) || empty($config['SMTP_HOST']))) || ($item['type']==='sms' && (empty($config['SMS_CLIENT_ID']) || empty($config['SMS_CLIENT_SECRET'])))) continue;

        $success = false;
        $error = null;

        $tags = json_decode($item["payload"] ?? "{}", true);
        if(($tags['category']??'')==='order_action'&&!shortageJobEligible($pdo,$item)){
            $pdo->prepare("UPDATE notification_queue SET status='failed',last_error='Order action no longer eligible. No message sent.',processed_at=NOW() WHERE id=?")->execute([$item['id']]);continue;
        }
        $broadcast = !empty($tags["broadcast"]);
        if ($broadcast) {
            if (
                !broadcastJobEligible($pdo, $item) ||
                empty(broadcastChannels()[$item["type"]])
            ) {
                $pdo->prepare(
                    "UPDATE notification_queue SET status='failed',last_error='Recipient eligibility changed before delivery.',processed_at=NOW() WHERE id=?",
                )->execute([$item["id"]]);
                continue;
            }
            // Record an uncertain outcome before contacting a provider: a crash must
            // not leave a broadcast pending for automatic duplicate transmission.
            $pdo->prepare(
                "UPDATE notification_queue SET status='failed',attempts=attempts+1,last_error='Delivery attempt started; provider outcome not recorded.',processed_at=NOW() WHERE id=?",
            )->execute([$item["id"]]);
        }
        try {
            if ($item["type"] === "email") {
                $success = $notifier->sendEmail(
                    $item["recipient"],
                    $item["subject"],
                    $item["message"],
                );
            } elseif ($item["type"] === "sms") {
                $success = $notifier->sendSMS(
                    $item["recipient"],
                    $item["message"],
                );
            }
        } catch (Exception $e) {
            $error = $e->getMessage();
        }

        if ($success) {
            // Update status to sent
            $upd = $pdo->prepare(
                "UPDATE notification_queue SET status = 'sent', last_error=NULL, processed_at = NOW() WHERE id = ?",
            );
            $upd->execute([$item["id"]]);
        } else {
            // Update attempts and status
            $attempts = $item["attempts"] + 1;
            $status = $broadcast || $attempts >= 3 ? "failed" : "pending";
            $nextSchedule = date("Y-m-d H:i:s", strtotime("+10 minutes")); // Retry after 10 mins

            $upd = $pdo->prepare(
                "UPDATE notification_queue SET status = ?, attempts = ?, last_error = ?, scheduled_at = ? WHERE id = ?",
            );
            $upd->execute([
                $status,
                $attempts,
                $error ?:
                ($broadcast
                    ? "Provider outcome unconfirmed. Review before any retry."
                    : "Gateway failure"),
                $nextSchedule,
                $item["id"],
            ]);

            logger(
                "error",
                "NOTIF_WORKER",
                "Failed processing #{$item["id"]} ({$item["type"]} to {$item["recipient"]}). Attempt $attempts.",
            );
        }
    }
} catch (Exception $e) {
    logger("error", "NOTIF_WORKER", "Fatal worker error: " . $e->getMessage());
    exit(1);
}

$pdo->query("SELECT RELEASE_LOCK('electrocom_notification_worker')");
@file_put_contents(
    $heartbeatFile,
    gmdate("c") .
        "\n" .
        (function_exists("gethostname") ? gethostname() : "worker"),
    LOCK_EX,
);
