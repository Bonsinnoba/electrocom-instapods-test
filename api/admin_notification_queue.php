<?php
require __DIR__ . "/../app/db.php";
require __DIR__ . "/../app/security.php";
header("Content-Type: application/json");
$actor = requireRole(["super", "store_manager"], $pdo);
$role = getUserRole($actor, $pdo);
if ($_SERVER["REQUEST_METHOD"] === "POST") {
    sendResponse(
        false,
        "Blind bulk retries are retired. Check the provider outcome before planning a new reviewed campaign.",
        null,
        409,
    );
}
if ($_SERVER["REQUEST_METHOD"] !== "GET") {
    sendResponse(false, "Method not allowed.", null, 405);
}
$status = $_GET["status"] ?? "failed";
if (!in_array($status, ["pending", "sent", "failed"], true)) {
    sendResponse(false, "Choose a valid queue status.", null, 400);
}
$stmt = $pdo->prepare(
    "SELECT id,type,recipient,subject,status,attempts,last_error,created_at,scheduled_at,processed_at,payload FROM notification_queue WHERE status=? ORDER BY id DESC LIMIT 200",
);
$stmt->execute([$status]);
$rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
$visible = [];
foreach ($rows as $row) {
    $tags = json_decode($row["payload"] ?? "{}", true);
    if ($role !== "super") {
        if (
            !empty($tags["broadcast"]) &&
            ($tags["audience_role"] ?? "") !== "customer"
        ) {
            continue;
        }
        if (empty($tags["broadcast"])) {
            if (empty($tags["user_id"])) {
                continue;
            }
            $check = $pdo->prepare("SELECT role FROM users WHERE id=?");
            $check->execute([$tags["user_id"]]);
            if ($check->fetchColumn() !== "customer") {
                continue;
            }
        }
    }
    unset($row["payload"]);
    $recipient = (string) $row["recipient"];
    $row["recipient"] =
        $row["type"] === "email"
            ? preg_replace('/^(.).*(@.*)$/u', '$1***$2', $recipient)
            : "***" . substr($recipient, -4);
    $visible[] = $row;
}
sendResponse(
    true,
    "Visible jobs from the latest 200 matching queue rows.",
    $visible,
);
