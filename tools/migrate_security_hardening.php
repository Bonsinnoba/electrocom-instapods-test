<?php
require_once dirname(__DIR__) . "/app/http.php";
requireCli();
if (!in_array("--apply", $argv, true)) {
    fwrite(STDERR, "Use --apply\n");
    exit(1);
}
require_once dirname(__DIR__) . "/app/db.php";
foreach (
    [
        "order_items" => [
            "variant_id" => "INT NULL",
            "variant_sku" => "VARCHAR(255) NULL",
            "selected_attributes" => "TEXT NULL",
            "selected_color" => "VARCHAR(80) NULL",
        ],
        "users" => [
            "auth_version" => "INT NOT NULL DEFAULT 0",
            "verification_expires_at" => "DATETIME NULL",
            "verification_attempts" => "INT NOT NULL DEFAULT 0",
        ],
        "password_resets" => ["attempts" => "INT NOT NULL DEFAULT 0"],
    ]
    as $table => $columns
) {
    $exists = $pdo->query("SHOW TABLES LIKE '$table'")->fetchColumn();
    if (!$exists && $table === "password_resets") {
        $pdo->exec(
            "CREATE TABLE password_resets (id INT AUTO_INCREMENT PRIMARY KEY,email VARCHAR(255) NOT NULL,token VARCHAR(255) NOT NULL,expires_at DATETIME NOT NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,INDEX(email)) ENGINE=InnoDB",
        );
    }
    foreach ($columns as $column => $type) {
        $q = $pdo->query("SHOW COLUMNS FROM `$table` LIKE '$column'");
        if (!$q->fetch()) {
            $pdo->exec("ALTER TABLE `$table` ADD COLUMN `$column` $type");
        }
    }
}
$pdo->exec("ALTER TABLE users MODIFY verification_code VARCHAR(80) NULL");
$pdo->exec(
    "CREATE TABLE IF NOT EXISTS security_request_limits (bucket_key CHAR(64) PRIMARY KEY,requests INT NOT NULL,expires_at DATETIME NOT NULL,INDEX(expires_at)) ENGINE=InnoDB",
);
echo "Security schema ready.\n";
