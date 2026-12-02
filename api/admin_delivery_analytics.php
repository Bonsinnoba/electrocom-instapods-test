<?php
require __DIR__ . "/../app/db.php";
require __DIR__ . "/../app/security.php";
header("Content-Type: application/json");
$actor = requireRole(["super", "store_manager", "marketing"], $pdo);
$role = getUserRole($actor, $pdo);
if ($_SERVER["REQUEST_METHOD"] !== "GET") {
    sendResponse(false, "Method not allowed.", null, 405);
}
$days = min(90, max(1, (int) ($_GET["days"] ?? 30)));
$since = gmdate("Y-m-d H:i:s", time() - $days * 86400);
$stmt = $pdo->prepare(
    "SELECT id,actor_id,summary_json FROM broadcast_reviews WHERE queued_at>=?",
);
$stmt->execute([$since]);
$campaigns = [];
$inApp = 0;
foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $c) {
    if ($role !== "marketing" || (int) $c["actor_id"] === $actor) {
        $campaigns[$c["id"]] = true;
        $summary = json_decode($c["summary_json"], true);
        $inApp += (int) ($summary["in_app"] ?? 0);
    }
}
$stmt = $pdo->prepare(
    "SELECT id,type,status,payload,created_at FROM notification_queue WHERE created_at>=? ORDER BY id DESC LIMIT 2001",
);
$stmt->execute([$since]);
$rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
$truncated = count($rows) > 2000;
$rows = array_slice($rows, 0, 2000);
$channels = [
    "email" => ["pending" => 0, "sent" => 0, "failed" => 0],
    "sms" => ["pending" => 0, "sent" => 0, "failed" => 0],
];
$count = 0;
foreach ($rows as $row) {
    $payload = json_decode($row["payload"] ?? "{}", true);
    if (!isset($campaigns[$payload["campaign_id"] ?? ""])) {
        continue;
    }
    $type = $row["type"];
    $status = $row["status"];
    if (isset($channels[$type][$status])) {
        $channels[$type][$status]++;
        $count++;
    }
}
sendResponse(true, "Broadcast queue outcomes.", [
    "days" => $days,
    "by_channel" => $channels,
    "in_app_broadcast_rows" => $inApp,
    "campaign_count" => count($campaigns),
    "queue_rows" => $count,
    "window_limit" => 2000,
    "truncated" => $truncated,
    "provider_delivery_tracked" => false,
]);
