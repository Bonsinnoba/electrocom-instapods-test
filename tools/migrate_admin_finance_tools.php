<?php
require_once dirname(__DIR__) . "/app/http.php";
requireCli();
if (!in_array("--apply", $argv, true)) {
    fwrite(
        STDERR,
        "Run with --apply to provision financial tool safeguards.\n",
    );
    exit(1);
}
require_once dirname(__DIR__) . "/app/db.php";
$pdo->exec(
    "CREATE TABLE IF NOT EXISTS admin_operations (operation_key VARCHAR(80) NOT NULL,operation_type VARCHAR(40) NOT NULL,actor_id INT NOT NULL,payload_hash CHAR(64) NOT NULL,response_json JSON NOT NULL,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(operation_key,operation_type))",
);
foreach (
    ["039_create_pos_shifts.sql", "040_create_pos_financial_ledger.sql"]
    as $file
) {
    $pdo->exec(
        file_get_contents(dirname(__DIR__) . "/api/migrations/" . $file),
    );
}
$pdo->exec(
    "CREATE TABLE IF NOT EXISTS pos_terminal_payments (payment_method VARCHAR(40) NOT NULL,payment_reference VARCHAR(100) NOT NULL,order_id INT NOT NULL,PRIMARY KEY(payment_method,payment_reference))",
);
$add = function ($table, $column, $definition) use ($pdo) {
    $cols = $pdo
        ->query("SHOW COLUMNS FROM " . $table)
        ->fetchAll(PDO::FETCH_COLUMN);
    if (!in_array($column, $cols, true)) {
        $pdo->exec(
            "ALTER TABLE " .
                $table .
                " ADD COLUMN " .
                $column .
                " " .
                $definition,
        );
    }
};
$add("orders", "order_type", "VARCHAR(20) NOT NULL DEFAULT 'online'");
$add("orders", "cashier_id", "INT NULL");
$add("orders", "customer_email", "VARCHAR(255) NULL");
$add("order_returns", "resolution_note", "TEXT NULL");
$add("order_returns", "resolved_at", "DATETIME NULL");
$add("order_returns", "restock", "TINYINT NOT NULL DEFAULT 1");
$add("order_returns", "source_report_id", "BIGINT NULL UNIQUE");
$add("refunds", "request_key", "VARCHAR(80) NULL UNIQUE");
$add("refunds", "request_hash", "CHAR(64) NULL");
$add("refunds", "gateway_request_ref", "VARCHAR(64) NULL UNIQUE");
$add("order_missing_items", "resolved_at", "DATETIME NULL");
$add("order_missing_items", "resolved_by", "INT NULL");
$add("order_missing_items", "resolution_note", "VARCHAR(255) NULL");
$add("order_missing_items", "customer_action", "VARCHAR(40) NULL");
$add("order_missing_items", "customer_notified_at", "DATETIME NULL");
echo "Financial tool safeguards provisioned. Historical records retained.\n";
