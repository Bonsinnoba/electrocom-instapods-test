<?php
require __DIR__ . "/../app/cors_middleware.php";
require __DIR__ . "/../app/db.php";
require __DIR__ . "/../app/security.php";
require __DIR__ . "/../app/report_export.php";
requireRole(["super", "store_manager", "accountant"], $pdo);
if ($_SERVER["REQUEST_METHOD"] !== "GET") {
    sendResponse(false, "Method not allowed.", null, 405);
}
$name = $_GET["file"] ?? "";
if (!is_string($name) || !preg_match('/^[A-Za-z0-9_-]+\.csv$/D', $name)) {
    sendResponse(false, "Invalid report name.", null, 400);
}
$root = realpath(__DIR__ . "/data/reports");
$file = realpath(__DIR__ . "/data/reports/" . $name);
if (
    !$root ||
    !$file ||
    !is_file($file) ||
    !str_starts_with($file, $root . DIRECTORY_SEPARATOR)
) {
    sendResponse(false, "Report not found.", null, 404);
}
streamReportCsv($file, $name);
