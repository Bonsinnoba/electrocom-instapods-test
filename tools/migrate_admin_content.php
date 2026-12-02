<?php
require_once dirname(__DIR__) . "/app/http.php";
requireCli();
if (!in_array("--apply", $argv, true)) {
    fwrite(
        STDERR,
        "Use --apply to provision content and broadcast workflows.\n",
    );
    exit(1);
}
require_once dirname(__DIR__) . "/app/db.php";
$pdo->exec(
    "CREATE TABLE IF NOT EXISTS broadcast_reviews (id CHAR(64) PRIMARY KEY,actor_id INT NOT NULL,payload_json JSON NOT NULL,audience_hash CHAR(64) NOT NULL,summary_json JSON NOT NULL,status VARCHAR(20) NOT NULL DEFAULT 'preview',expires_at DATETIME NOT NULL,queued_at DATETIME NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,INDEX idx_actor (actor_id,created_at)) ENGINE=InnoDB",
);
$columns = $pdo
    ->query("SHOW COLUMNS FROM cms_pages")
    ->fetchAll(PDO::FETCH_COLUMN);
foreach (
    [
        "admin_version" => "INT NOT NULL DEFAULT 0",
        "draft_title" => "VARCHAR(255) NULL",
        "draft_content" => "LONGTEXT NULL",
        "draft_slug" => "VARCHAR(100) NULL",
    ]
    as $name => $definition
) {
    if (!in_array($name, $columns, true)) {
        $pdo->exec("ALTER TABLE cms_pages ADD COLUMN $name $definition");
    }
}
$pdo->exec(
    "CREATE TABLE IF NOT EXISTS cms_revisions (id BIGINT AUTO_INCREMENT PRIMARY KEY,page_id INT NOT NULL,actor_id INT NOT NULL,action VARCHAR(20) NOT NULL,reason VARCHAR(500) NOT NULL,snapshot_json JSON NOT NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,INDEX idx_page (page_id,id)) ENGINE=InnoDB",
);
$pdo->exec(
    "CREATE TABLE IF NOT EXISTS system_logs (id BIGINT AUTO_INCREMENT PRIMARY KEY,level VARCHAR(20) NOT NULL,source VARCHAR(100) NOT NULL,method_uri VARCHAR(500) NULL,ip VARCHAR(45) NULL,user_id INT NULL,message TEXT,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,INDEX idx_created (created_at)) ENGINE=InnoDB",
);
echo "Content and broadcast workflows provisioned. Existing live content retained.\n";
