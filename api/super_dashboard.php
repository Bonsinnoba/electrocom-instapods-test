<?php
require __DIR__ . "/../app/cors_middleware.php";
require __DIR__ . "/../app/db.php";
require __DIR__ . "/../app/security.php";
require __DIR__ . "/../app/admin_broadcast_workflow.php";
header("Content-Type: application/json");
header("Cache-Control: no-store");
requireRole("super", $pdo);
if ($_SERVER["REQUEST_METHOD"] !== "GET") {
    sendResponse(false, "System overview is read-only.", null, 405);
}
try {
    $orders = $pdo
        ->query("SELECT status,COUNT(*) count FROM orders GROUP BY status")
        ->fetchAll(PDO::FETCH_ASSOC);
    $users = $pdo
        ->query(
            "SELECT role,status,COUNT(*) count FROM users GROUP BY role,status",
        )
        ->fetchAll(PDO::FETCH_ASSOC);
    $products = $pdo
        ->query("SELECT status,COUNT(*) count FROM products GROUP BY status")
        ->fetchAll(PDO::FETCH_ASSOC);
    $queue = $pdo
        ->query(
            "SELECT type,status,COUNT(*) count,MAX(processed_at) last_processed FROM notification_queue GROUP BY type,status",
        )
        ->fetchAll(PDO::FETCH_ASSOC);
    $diskTotal = @disk_total_space(__DIR__);
    $diskFree = @disk_free_space(__DIR__);
    sendResponse(true, "System snapshot loaded.", [
        "as_of" => gmdate("c"),
        "orders" => $orders,
        "accounts" => $users,
        "catalog" => $products,
        "queue" => $queue,
        "channels" => broadcastChannels(),
        "runtime" => [
            "php_version" => PHP_VERSION,
            "database_connected" => true,
            "php_request_memory_mib" => round(
                memory_get_usage(true) / 1048576,
                2,
            ),
            "filesystem_free_gib" =>
                $diskFree === false ? null : round($diskFree / 1073741824, 2),
            "filesystem_total_gib" =>
                $diskTotal === false ? null : round($diskTotal / 1073741824, 2),
        ],
        "definition" =>
            "Counts reflect current database records. Queue sent means worker acceptance, not provider-confirmed delivery. Filesystem capacity is the application container filesystem; PHP memory covers this request, not host RAM.",
    ]);
} catch (Throwable $e) {
    error_log("System overview: " . $e->getMessage());
    sendResponse(false, "Unable to load system overview.", null, 500);
}
