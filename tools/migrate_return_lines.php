<?php
require_once dirname(__DIR__) . "/app/http.php";
requireCli();
if (!in_array("--apply", $argv, true)) {
    fwrite(STDERR, "Use --apply\n");
    exit(1);
}
require_once dirname(__DIR__) . "/app/db.php";
if (
    !$pdo
        ->query("SHOW COLUMNS FROM order_returns LIKE 'order_item_id'")
        ->fetch()
) {
    $pdo->exec(
        "ALTER TABLE order_returns ADD COLUMN order_item_id INT NULL, ADD INDEX idx_return_line(order_item_id)",
    );
}
echo "Exact return lines provisioned; historical records remain unassigned.\n";
