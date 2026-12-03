<?php
require_once dirname(__DIR__) . "/app/http.php";
requireCli();
if (!in_array("--apply", $argv, true)) {
    fwrite(STDERR, "Use --apply for staff workflow metadata.\n");
    exit(1);
}
require_once dirname(__DIR__) . "/app/db.php";
foreach (
    [
        "notifications" => ["dismissed_at" => "DATETIME NULL"],
        "admin_messages" => [
            "deleted_at" => "DATETIME NULL",
            "admin_version" => "INT NOT NULL DEFAULT 0",
        ],
    ]
    as $table => $fields
) {
    $columns = $pdo
        ->query("SHOW COLUMNS FROM $table")
        ->fetchAll(PDO::FETCH_COLUMN);
    foreach ($fields as $field => $type) {
        if (!in_array($field, $columns, true)) {
            $pdo->exec("ALTER TABLE $table ADD COLUMN $field $type");
        }
    }
}
$pdo->exec(
    "CREATE TABLE IF NOT EXISTS staff_workflow_operations (operation_key VARCHAR(64) PRIMARY KEY,actor_id INT NOT NULL,request_hash CHAR(64) NOT NULL,result_json JSON NOT NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB",
);
echo "Staff workflow metadata ready; existing messages and notifications retained.\n";
