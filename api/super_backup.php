<?php
require __DIR__ . "/../app/db.php";
require __DIR__ . "/../app/security.php";
header("Content-Type: application/json");
$actor = requireRole("super", $pdo);
$dir = __DIR__ . "/backups";
$root = realpath($dir);
$files = [];
if ($root) {
    foreach (scandir($root) as $name) {
        if (preg_match('/^[a-zA-Z0-9_.-]+\.sql(?:\.gz)?(?:\.enc)?$/D', $name)) {
            $path = realpath($root . "/" . $name);
            if ($path && dirname($path) === $root && is_file($path)) {
                $files[] = [
                    "name" => $name,
                    "size" => filesize($path),
                    "date" => gmdate("Y-m-d H:i:s", filemtime($path)),
                    "downloadable" => is_readable($path),
                ];
            }
        }
    }
}
usort($files, fn($a, $b) => strcmp($b["date"], $a["date"]));
if ($_SERVER["REQUEST_METHOD"] === "GET") {
    sendResponse(true, "Backup inventory.", [
        "backups" => $files,
        "restore_tested" => false,
    ]);
}
if ($_SERVER["REQUEST_METHOD"] !== "POST") {
    sendResponse(false, "Method not allowed.", null, 405);
}
$body = json_decode(file_get_contents("php://input"), true);
if (!is_array($body) || ($body["action"] ?? "") !== "download") {
    sendResponse(
        false,
        "Creation and restoration are operator CLI workflows. Browser deletion and restore are retired.",
        null,
        409,
    );
}
$password = $body["password"] ?? "";
if (!is_string($password) || strlen($password) > 1024) {
    sendResponse(false, "Verify your account password.", null, 400);
}
checkRateLimit($pdo, 5, 300, "backup_download");
if (!verifyReauthentication($pdo, $actor, $password, false)) {
    sendResponse(false, "Account password is incorrect.", null, 400);
}
$name = $body["file"] ?? "";
if (!is_string($name) || !in_array($name, array_column($files, "name"), true)) {
    sendResponse(false, "Backup not found.", null, 404);
}
$path = realpath($root . "/" . $name);
if (!$path || dirname($path) !== $root) {
    sendResponse(false, "Backup not found.", null, 404);
}
if (!is_readable($path)) {
    sendResponse(
        false,
        "This operator-owned backup is not readable by the web service.",
        null,
        409,
    );
}
header("Content-Type: application/octet-stream");
header("Cache-Control: no-store");
header('Content-Disposition: attachment; filename="' . $name . '"');
header("Content-Length: " . filesize($path));
readfile($path);
exit();
