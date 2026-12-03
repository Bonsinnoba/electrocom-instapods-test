<?php
require_once dirname(__DIR__) . "/app/http.php";
requireCli();
require_once dirname(__DIR__) . "/app/db.php";
require_once dirname(__DIR__) . "/app/picking_workflow.php";
try {
    pickingLock($pdo);
    pickingScheduleLocked($pdo);
    $pdo->commit();
    echo "Picking queue reconciled.\n";
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    fwrite(STDERR, "Picking queue reconciliation failed.\n");
    error_log($e->getMessage());
    exit(1);
}
