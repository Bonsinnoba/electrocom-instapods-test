<?php
require_once dirname(__DIR__) . "/app/http.php";
requireCli();
require_once dirname(__DIR__) . "/app/db.php";
$jobs = [
    "maintenance" => "tools/session_maintenance.php",
    "picking" => "tools/dispatch_picking.php",
    "notifications" => "api/cron_process_notifications.php",
    "emails" => "api/cron_process_emails.php",
    "webhooks" => "api/cron_process_webhooks.php",
    "payments" => "api/cron_reconcile_payments.php",
    "backup" => "tools/backup_database.php",
];
$name = $argv[1] ?? "";
if (!isset($jobs[$name])) {
    fwrite(STDERR, "Unknown worker.\n");
    exit(2);
}
$dir = dirname(__DIR__) . "/api/data/worker_status";
if (!is_dir($dir)) {
    mkdir($dir, 0700, true);
}
$lock = fopen($dir . "/" . $name . ".lock", "c");
if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) {
    exit(0);
}
$state = [
    "job" => $name,
    "started_at" => gmdate("c"),
    "finished_at" => null,
    "status" => "running",
    "exit_code" => null,
];
$write = function () use (&$state, $dir, $name) {
    $tmp = $dir . "/" . $name . ".tmp";
    file_put_contents($tmp, json_encode($state, JSON_PRETTY_PRINT), LOCK_EX);
    rename($tmp, $dir . "/" . $name . ".json");
};
try {
    $paused =
        ($name === "emails" &&
            !array_filter(
                [
                    $config["EMAIL_SMTP_ENABLED"] ?? false,
                    $config["EMAIL_MAILGUN_ENABLED"] ?? false,
                    $config["EMAIL_SENDGRID_ENABLED"] ?? false,
                ],
                fn($v) => filter_var($v, FILTER_VALIDATE_BOOLEAN),
            )) ||
        ($name === "payments" && empty($config["PAYSTACK_SECRET"]));
    if ($paused) {
        $state["status"] = "paused_configuration";
        $state["finished_at"] = gmdate("c");
        $write();
        echo "$name paused: provider configuration pending.\n";
        exit(0);
    }
    $write();
    $command = [PHP_BINARY, dirname(__DIR__) . "/" . $jobs[$name]];
    if ($name === "backup") {
        $command[] = "--create";
    }
    $process = proc_open(
        $command,
        [0 => ["file", "/dev/null", "r"], 1 => STDOUT, 2 => STDERR],
        $pipes,
        dirname(__DIR__),
        null,
        ["bypass_shell" => true],
    );
    if (!is_resource($process)) {
        throw new RuntimeException("Worker could not start");
    }
    $code = proc_close($process);
    $state["exit_code"] = $code;
    $state["finished_at"] = gmdate("c");
    $state["status"] = $code === 0 ? "ok" : "failed";
    $write();
    exit($code === 0 ? 0 : 1);
} catch (Throwable $e) {
    $state["status"] = "failed";
    $state["finished_at"] = gmdate("c");
    $state["exit_code"] = 1;
    $write();
    fwrite(STDERR, "$name worker failed.\n");
    exit(1);
}
