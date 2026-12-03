<?php
require_once __DIR__ . "/../app/cors_middleware.php";
require_once __DIR__ . "/../app/db.php";
require_once __DIR__ . "/../app/security.php";
header("Content-Type: application/json");
header("Cache-Control: no-store");
requireRole(["super", "store_manager", "accountant"], $pdo);
if ($_SERVER["REQUEST_METHOD"] !== "GET") {
    sendResponse(false, "Report inventory is read-only.", null, 405);
}
$root = realpath(__DIR__ . "/data/reports");
$files = [];
if ($root) {
    foreach (scandir($root) as $name) {
        if (!preg_match('/^[A-Za-z0-9_-]+\.csv$/D', $name)) {
            continue;
        }
        $file = realpath($root . "/" . $name);
        if (
            !$file ||
            !is_file($file) ||
            !str_starts_with($file, $root . DIRECTORY_SEPARATOR)
        ) {
            continue;
        }
        $files[] = [
            "filename" => $name,
            "created_at" => gmdate("c", filemtime($file)),
            "size" => filesize($file),
        ];
    };
}
usort(
    $files,
    fn($a, $b) => strcmp($b["created_at"], $a["created_at"]) ?:
    strcmp($a["filename"], $b["filename"]),
);
sendResponse(true, "Archived report inventory loaded.", $files);
