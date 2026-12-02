<?php
require_once dirname(__DIR__) . "/app/http.php";
requireCli();
if (!in_array("--apply", $argv, true)) {
    fwrite(
        STDERR,
        "Use --apply to provision reviewed moderation and pickup editing.\n",
    );
    exit(1);
}
require_once dirname(__DIR__) . "/app/db.php";
foreach (
    [
        "product_reviews" => ["is_hidden" => "TINYINT NOT NULL DEFAULT 0"],
        "pickup_locations" => [
            "admin_version" => "INT NOT NULL DEFAULT 0",
            "creation_key" => "VARCHAR(64) NULL UNIQUE",
            "creation_hash" => "CHAR(64) NULL",
        ],
    ]
    as $table => $fields
) {
    $columns = $pdo
        ->query("SHOW COLUMNS FROM $table")
        ->fetchAll(PDO::FETCH_COLUMN);
    foreach ($fields as $name => $type) {
        if (!in_array($name, $columns, true)) {
            $pdo->exec("ALTER TABLE $table ADD COLUMN $name $type");
        }
    }
}
$pdo->exec(
    "CREATE TABLE IF NOT EXISTS admin_audit_logs (id BIGINT AUTO_INCREMENT PRIMARY KEY,actor_user_id INT NOT NULL,actor_role VARCHAR(50),action VARCHAR(120) NOT NULL,entity_type VARCHAR(80) NOT NULL,entity_id VARCHAR(120),changes_json JSON,ip_address VARCHAR(45),user_agent VARCHAR(255),created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,INDEX idx_actor_created(actor_user_id,created_at),INDEX idx_entity(entity_type,entity_id)) ENGINE=InnoDB",
);
echo "Reviewed moderation and pickup schema ready; existing data retained.\n";
