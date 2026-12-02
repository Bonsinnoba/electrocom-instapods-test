<?php
require_once dirname(__DIR__) . "/app/http.php";
requireCli();
if (!in_array("--apply", $argv, true)) {
    fwrite(STDERR, "Use --apply to provision staff PIN sessions.\n");
    exit(1);
}
require_once dirname(__DIR__) . "/app/db.php";
$pdo->exec(
    "CREATE TABLE IF NOT EXISTS admin_pin_credentials (user_id INT PRIMARY KEY,pin_hash VARCHAR(255) NOT NULL,version INT NOT NULL DEFAULT 1,updated_at DATETIME NOT NULL) ENGINE=InnoDB",
);
$pdo->exec(
    "CREATE TABLE IF NOT EXISTS admin_pin_attempts (user_id INT PRIMARY KEY,failed_attempts INT NOT NULL DEFAULT 0,blocked_until DATETIME NULL) ENGINE=InnoDB",
);
$pdo->exec(
    "CREATE TABLE IF NOT EXISTS admin_pin_sessions (id CHAR(64) PRIMARY KEY,user_id INT NOT NULL,refresh_hash CHAR(64) NOT NULL UNIQUE,created_at DATETIME NOT NULL,expires_at DATETIME NOT NULL,last_activity_at DATETIME NOT NULL,locked_at DATETIME NULL,revoked_at DATETIME NULL,pin_version INT NOT NULL DEFAULT 0,INDEX idx_user (user_id)) ENGINE=InnoDB",
);
$pdo->exec(
    "CREATE TABLE IF NOT EXISTS admin_pin_audit (id BIGINT AUTO_INCREMENT PRIMARY KEY,user_id INT NOT NULL,session_id CHAR(64) NOT NULL,action VARCHAR(40) NOT NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,INDEX idx_user (user_id,id)) ENGINE=InnoDB",
);
echo "Staff PIN sessions provisioned. Existing staff sessions require password sign-in.\n";
