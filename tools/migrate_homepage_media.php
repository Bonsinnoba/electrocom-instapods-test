<?php
require_once dirname(__DIR__) . "/app/http.php";
requireCli();
if (!in_array("--apply", $argv, true)) {
    fwrite(STDERR, "Use --apply to provision reviewed homepage media.\n");
    exit(1);
}
require_once dirname(__DIR__) . "/app/db.php";
$pdo->exec(
    "CREATE TABLE IF NOT EXISTS homepage_media_collections (kind VARCHAR(20) PRIMARY KEY,version INT NOT NULL DEFAULT 0) ENGINE=InnoDB",
);
$pdo->exec(
    "INSERT IGNORE INTO homepage_media_collections (kind) VALUES ('hero'),('partners')",
);
$pdo->exec(
    "CREATE TABLE IF NOT EXISTS homepage_media_operations (operation_key VARCHAR(64) PRIMARY KEY,actor_id INT NOT NULL,request_hash CHAR(64) NOT NULL,result_json JSON NOT NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB",
);
foreach (["slider_images", "partners"] as $table) {
    $columns = $pdo
        ->query("SHOW COLUMNS FROM $table")
        ->fetchAll(PDO::FETCH_COLUMN);
    if (!in_array("media_format_version", $columns, true)) {
        $pdo->exec(
            "ALTER TABLE $table ADD COLUMN media_format_version INT NOT NULL DEFAULT 0",
        );
    }
}
echo "Homepage media workflow ready. Existing slides, logos and publication states retained.\n";
