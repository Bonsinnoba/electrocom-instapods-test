<?php
require_once dirname(__DIR__) . "/app/http.php";
requireCli();
require_once dirname(__DIR__) . "/app/db.php";
$pdo->beginTransaction();
try {
    $pdo->exec("DELETE FROM security_request_limits WHERE expires_at<NOW()");
    $pdo->exec("DELETE FROM password_resets WHERE expires_at<NOW()");
    $pdo->exec("DELETE FROM revoked_tokens WHERE expires_at<NOW()");
    $pdo->exec(
        "DELETE FROM refresh_tokens WHERE expires_at<DATE_SUB(NOW(),INTERVAL 30 DAY)",
    );
    $pdo->exec("DELETE FROM storefront_sessions WHERE expires_at<DATE_SUB(NOW(),INTERVAL 30 DAY)");
    $pdo->commit();
    echo "Expired security records pruned.\n";
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    fwrite(STDERR, "Security maintenance failed.\n");
    exit(1);
}
