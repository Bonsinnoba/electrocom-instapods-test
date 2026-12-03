<?php
require_once dirname(__DIR__) . "/app/http.php";
requireCli();
if (!in_array("--apply", $argv, true)) {
    fwrite(
        STDERR,
        "Use --apply for the additive picking workflow migration.\n",
    );
    exit(1);
}
require_once dirname(__DIR__) . "/app/db.php";
foreach (
    explode(";", file_get_contents(__DIR__ . "/picking_schema.sql"))
    as $sql
) {
    if (trim($sql) !== "") {
        $pdo->exec($sql);
    }
}
echo "Picking workflow tables ready. Existing order and delivery history retained.\n";
