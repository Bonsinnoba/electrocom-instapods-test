<?php
require_once __DIR__ . "/../app/cors_middleware.php";
require_once __DIR__ . "/../app/db.php";
require_once __DIR__ . "/../app/homepage_media.php";
header("Content-Type: application/json");
header("Cache-Control: no-store");
try {
    echo json_encode([
        "success" => true,
        "data" => homepagePublicRows($pdo, "partners"),
    ]);
} catch (Throwable $e) {
    error_log("Homepage media read: " . $e->getMessage());
    http_response_code(500);
    echo json_encode([
        "success" => false,
        "message" => "Unable to load homepage media.",
        "data" => [],
    ]);
}
