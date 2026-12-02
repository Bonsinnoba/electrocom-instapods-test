<?php
require_once dirname(__DIR__) . "/app/http.php";
requireCli();
if (!in_array("--apply", $argv, true)) {
    fwrite(STDERR, "Use --apply to provision account access safeguards.\n");
    exit(1);
}
require_once dirname(__DIR__) . "/app/db.php";
$columns = $pdo->query("SHOW COLUMNS FROM users")->fetchAll(PDO::FETCH_COLUMN);
if (!in_array("admin_version", $columns, true)) {
    $pdo->exec(
        "ALTER TABLE users ADD COLUMN admin_version INT NOT NULL DEFAULT 0",
    );
}
$pdo->exec(
    "CREATE TABLE IF NOT EXISTS account_access_audit (id BIGINT AUTO_INCREMENT PRIMARY KEY,actor_id INT NOT NULL,target_id INT NOT NULL,action VARCHAR(40) NOT NULL,previous_value VARCHAR(50) NOT NULL,new_value VARCHAR(50) NOT NULL,reason VARCHAR(500) NOT NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,INDEX idx_target (target_id,id))",
);
echo "Account access safeguards provisioned.\n";
