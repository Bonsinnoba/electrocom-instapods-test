<?php
require __DIR__ . "/../app/db.php";
require __DIR__ . "/../app/security.php";
header("Content-Type: application/json");
requireRole("super", $pdo);
if ($_SERVER["REQUEST_METHOD"] !== "GET") {
    sendResponse(
        false,
        "Log deletion is retired. Operational and audit history is retained.",
        null,
        409,
    );
}
$level = $_GET["level"] ?? "all";
$search = is_string($_GET["search"] ?? null) ? trim($_GET["search"]) : "";
$cursor = max(0, (int) ($_GET["before"] ?? 0));
if (
    !in_array(
        $level,
        ["all", "error", "warn", "warning", "info", "ok", "success", "debug"],
        true,
    ) ||
    strlen($search) > 150
) {
    sendResponse(false, "Invalid log filters.", null, 400);
}
$where = ["1=1"];
$args = [];
if ($level !== "all") {
    $where[] = "level=?";
    $args[] = $level;
}
if ($search !== "") {
    $where[] = "(message LIKE ? OR source LIKE ?)";
    $args[] = "%" . $search . "%";
    $args[] = "%" . $search . "%";
}
if ($cursor) {
    $where[] = "id<?";
    $args[] = $cursor;
}
$stmt = $pdo->prepare(
    "SELECT id,level,source,method_uri AS context,ip,user_id AS uid,message AS msg,created_at AS ts FROM system_logs WHERE " .
        implode(" AND ", $where) .
        " ORDER BY id DESC LIMIT 101",
);
$stmt->execute($args);
$rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
$more = count($rows) > 100;
$rows = array_slice($rows, 0, 100);
foreach ($rows as &$row) {
    $row["context"] = preg_replace(
        "/([?&](?:token|dl_token|code|key|secret|password)=)[^&\s]*/i",
        '$1[redacted]',
        rawurldecode($row["context"] ?? ""),
    );
    $row["msg"] = preg_replace(
        "/[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/",
        "[redacted JWT]",
        $row["msg"] ?? "",
    );
    $row["msg"] = preg_replace(
        "/((?:password|token|secret|authorization)[=:]\s*)\S+/i",
        '$1[redacted]',
        $row["msg"] ?? "",
    );
}
sendResponse(true, "Operational log window.", [
    "rows" => $rows,
    "next_cursor" => $more ? (int) end($rows)["id"] : null,
]);
