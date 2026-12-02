<?php
/** Create an operator-owned snapshot without exposing credentials in process arguments. */
require_once __DIR__ . "/../app/http.php";
requireCli();
if (!in_array("--create", $argv, true)) {
    fwrite(
        STDERR,
        "Use --create to write a retained database snapshot. No files are deleted.\n",
    );
    exit(1);
}
umask(0077);
$config = require __DIR__ . "/../app/config.php";
$dir = dirname(__DIR__) . "/api/backups";
if (!is_dir($dir) && !mkdir($dir, 0700, true)) {
    throw new RuntimeException("Cannot create backup directory.");
}
$credentials = tempnam(sys_get_temp_dir(), "electrocom-backup-");
chmod($credentials, 0600);
$escape = function ($v) {
    if (strpbrk((string) $v, "\r\n\0") !== false) {
        throw new RuntimeException(
            "Invalid database connection configuration.",
        );
    }
    return '"' . str_replace(["\\", '"'], ["\\\\", '\\"'], (string) $v) . '"';
};
$name =
    "snapshot_" .
    gmdate("Ymd_His") .
    "_" .
    bin2hex(random_bytes(4)) .
    ".sql.gz";
$path = $dir . "/" . $name;
$partial = $path . ".partial";
$process = null;
$gzip = null;
$failed = false;
try {
    $ini =
        "[client]\nhost=" .
        $escape($config["DB_HOST"]) .
        "\nport=" .
        (int) ($config["DB_PORT"] ?? 3306) .
        "\nuser=" .
        $escape($config["DB_USER"]) .
        "\npassword=" .
        $escape($config["DB_PASS"]) .
        "\n";
    file_put_contents($credentials, $ini);
    $pipes = [];
    $process = proc_open(
        [
            "mysqldump",
            "--defaults-extra-file=" . $credentials,
            "--single-transaction",
            "--no-tablespaces",
            "--quick",
            "--routines",
            "--triggers",
            "--",
            $config["DB_NAME"],
        ],
        [
            0 => ["pipe", "r"],
            1 => ["pipe", "w"],
            2 => ["file", $dir . "/" . $name . ".stderr", "w"],
        ],
        $pipes,
    );
    if (!is_resource($process)) {
        throw new RuntimeException("Unable to start database snapshot.");
    }
    fclose($pipes[0]);
    $gzip = gzopen($partial, "wb6");
    if (!$gzip) {
        throw new RuntimeException("Unable to write snapshot.");
    }
    while (!feof($pipes[1])) {
        $chunk = fread($pipes[1], 65536);
        if ($chunk === false || gzwrite($gzip, $chunk) !== strlen($chunk)) {
            throw new RuntimeException("Snapshot stream failed.");
        }
    }
    fclose($pipes[1]);
    gzclose($gzip);
    $gzip = null;
    $exit = proc_close($process);
    $process = null;
    if ($exit !== 0 || filesize($partial) < 20) {
        throw new RuntimeException(
            "Database dump failed; inspect the private stderr file.",
        );
    }
    rename($partial, $path);
    chmod($path, 0600);
    file_put_contents(
        $path . ".sha256",
        hash_file("sha256", $path) . "  " . $name . "\n",
    );
    chmod($path . ".sha256", 0600);
    echo "Created retained snapshot: $name. A restore drill is still required.\n";
} catch (Throwable $e) {
    if (is_resource($gzip)) {
        gzclose($gzip);
    }
    if (is_resource($process)) {
        proc_terminate($process);
        proc_close($process);
    }
    if (is_file($partial)) {
        unlink($partial);
    }
    fwrite(STDERR, $e->getMessage() . "\n");
    $failed = true;
} finally {
    if (is_file($credentials)) {
        unlink($credentials);
    }
}

exit($failed ? 1 : 0);
