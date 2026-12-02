<?php
require_once dirname(__DIR__) . "/app/http.php";
requireCli();
if (!in_array("--apply", $argv, true)) {
    fwrite(STDERR, "Use --apply to provision coupon controls.\n");
    exit(1);
}
require_once dirname(__DIR__) . "/app/db.php";
$columns = $pdo
    ->query("SHOW COLUMNS FROM coupons")
    ->fetchAll(PDO::FETCH_COLUMN);
if (!in_array("admin_version", $columns, true)) {
    $pdo->exec(
        "ALTER TABLE coupons ADD COLUMN admin_version INT NOT NULL DEFAULT 0",
    );
}
$pdo->exec(
    "CREATE TABLE IF NOT EXISTS coupon_change_audit (id BIGINT AUTO_INCREMENT PRIMARY KEY,actor_id INT NOT NULL,coupon_id INT NOT NULL,reason VARCHAR(500) NOT NULL,before_json JSON NULL,after_json JSON NOT NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,INDEX idx_coupon (coupon_id,id)) ENGINE=InnoDB",
);
echo "Coupon controls provisioned.\n";
