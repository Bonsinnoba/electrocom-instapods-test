<?php
require_once __DIR__ . "/../app/http.php";
requireCli();
// Scheduled creation shares the operator CLI. Retention is not an implicit delete.
$argv[] = "--create";
require __DIR__ . "/../tools/backup_database.php";
