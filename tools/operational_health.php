<?php
require_once dirname(__DIR__) . "/app/http.php";
requireCli();
require_once dirname(__DIR__) . "/app/db.php";
$root = dirname(__DIR__);
$issues = [];
$workers = [];
foreach (
    [
        "maintenance" => 7500,
        "picking" => 240,
        "notifications" => 240,
        "emails" => 240,
        "webhooks" => 240,
        "payments" => 900,
        "backup" => 90000,
    ]
    as $job => $maxAge
) {
    $file = $root . "/api/data/worker_status/" . $job . ".json";
    $s = is_file($file) ? json_decode(file_get_contents($file), true) : null;
    $workers[$job] = $s
        ? ["status" => $s["status"], "finished_at" => $s["finished_at"]]
        : ["status" => "missing"];
    if (
        !$s ||
        !in_array($s["status"], ["ok", "paused_configuration", "running"], true) ||
        time() - strtotime(($s["status"] === "running" ? ($s["started_at"] ?? null) : ($s["finished_at"] ?? null)) ?? "1970-01-01") > $maxAge
    ) {
        $issues[] = "$job worker missing, stale or failed";
    }
}
$files = glob($root . "/api/backups/snapshot_*.sql.gz");
rsort($files);
$latest = $files[0] ?? null;
$backup = [
    "present" => (bool) $latest,
    "checksum_valid" => false,
    "age_seconds" => $latest ? time() - filemtime($latest) : null,
];
if ($latest) {
    $hash = trim(
        explode(" ", trim(@file_get_contents($latest . ".sha256") ?: ""))[0],
    );
    $backup["checksum_valid"] =
        strlen($hash) === 64 &&
        hash_equals($hash, hash_file("sha256", $latest));
}
if (!$latest || !$backup["checksum_valid"] || $backup["age_seconds"] > 90000) {
    $issues[] = "Verified daily database snapshot missing or stale";
}
if (disk_free_space($root) < 500 * 1024 * 1024) {
    $issues[] = "Application storage below 500 MiB";
}
$deadLetters = (int) $pdo
    ->query(
        "SELECT COUNT(*) FROM webhook_events WHERE status='failed' AND attempts>=5",
    )
    ->fetchColumn();
if ($deadLetters) {
    $issues[] = "Payment webhooks need manual recovery";
}
$queue = $pdo
    ->query(
        "SELECT status,COUNT(*) AS total FROM notification_queue GROUP BY status",
    )
    ->fetchAll(PDO::FETCH_ASSOC);
$report = [
    "checked_at" => gmdate("c"),
    "status" => $issues ? "attention" : "ok",
    "issues" => $issues,
    "workers" => $workers,
    "backup" => $backup,
    "notification_queue" => $queue,
    "webhook_dead_letters" => $deadLetters,
    "provider_verification" => "deferred_by_operator",
];
$path = $root . "/api/data/operational_health.json";
file_put_contents($path, json_encode($report, JSON_PRETTY_PRINT), LOCK_EX);
if ($issues && in_array("--notify", $argv, true)) {
    $throttle = $root . "/api/data/operational_alert_at";
    if (!is_file($throttle) || time() - filemtime($throttle) > 3600) {
        $q = $pdo->prepare(
            "INSERT INTO notifications(user_id,title,message,type,audience,recipient_role) SELECT id,'Operations need attention',?,'security','staff',role FROM users WHERE role='super' AND status='Active'",
        );
        $q->execute([implode("; ", $issues)]);
        file_put_contents($throttle, gmdate("c"));
    }
}
echo json_encode($report, JSON_PRETTY_PRINT) . "\n";
exit($issues ? 1 : 0);
