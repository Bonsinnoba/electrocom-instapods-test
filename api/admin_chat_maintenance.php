<?php
require __DIR__ . "/../app/db.php";
require __DIR__ . "/../app/security.php";
requireRole(["super", "store_manager"], $pdo);
header("Content-Type: application/json");
if (
    $_SERVER["REQUEST_METHOD"] === "GET" &&
    ($_GET["action"] ?? "") === "stats"
) {
    sendResponse(
        true,
        "Team-channel retention overview.",
        $pdo
            ->query(
                "SELECT COUNT(*) total_messages,SUM(CASE WHEN deleted_at IS NOT NULL THEN 1 ELSE 0 END) removed_messages FROM admin_messages WHERE receiver_id IS NULL",
            )
            ->fetch(PDO::FETCH_ASSOC),
    );
}
sendResponse(
    false,
    "Browser pruning and attachment deletion are retired. Retention is an operator workflow.",
    null,
    410,
);
