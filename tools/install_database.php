<?php
/** Install the frozen baseline into an explicitly selected, empty database. */
require_once dirname(__DIR__) . '/app/http.php';
requireCli();

$options = getopt('', ['database:', 'help']);
if (isset($options['help'])) {
    echo "Usage: php tools/install_database.php --database=NAME\n";
    echo "Set DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASS and DB_SSL in the process environment.\n";
    echo "Does not read .env files, create databases, or modify nonempty databases.\n";
    exit(0);
}

$pdo = null;
$lock = null;
try {
    $env = [];
    foreach (['DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASS', 'DB_SSL'] as $key) {
        $value = getenv($key);
        if ($value === false || ($value === '' && $key !== 'DB_PASS')) {
            throw new RuntimeException("Missing process environment variable: $key");
        }
        $env[$key] = $value;
    }
    $name = $env['DB_NAME'];
    if (!is_string($options['database'] ?? null) || $options['database'] !== $name) {
        throw new RuntimeException('--database must exactly match DB_NAME.');
    }
    if (!preg_match('/^[a-zA-Z0-9_]+$/D', $name)
        || in_array(strtolower($name), ['mysql', 'sys', 'information_schema', 'performance_schema'], true)) {
        throw new RuntimeException('Refusing invalid or system database name.');
    }
    if (!ctype_digit($env['DB_PORT']) || (int)$env['DB_PORT'] < 1 || (int)$env['DB_PORT'] > 65535
        || preg_match('/[;\x00-\x20]/', $env['DB_HOST'])) {
        throw new RuntimeException('Invalid DB_HOST or DB_PORT.');
    }
    $ssl = filter_var($env['DB_SSL'], FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
    if ($ssl === null) throw new RuntimeException('DB_SSL must be true or false.');
    $pdoOptions = [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_EMULATE_PREPARES => false];
    if ($ssl) {
        $ca = getenv('DB_SSL_CA');
        if (!$ca || !is_file($ca)) throw new RuntimeException('DB_SSL=true requires a readable DB_SSL_CA file.');
        $pdoOptions[PDO::MYSQL_ATTR_SSL_CA] = $ca;
        $pdoOptions[PDO::MYSQL_ATTR_SSL_VERIFY_SERVER_CERT] = true;
    }
    $pdo = new PDO("mysql:host={$env['DB_HOST']};port={$env['DB_PORT']};dbname=$name;charset=utf8mb4",
        $env['DB_USER'], $env['DB_PASS'], $pdoOptions);
    $lock = 'electrocom_install_' . substr(hash('sha256', $name), 0, 40);
    $stmt = $pdo->prepare('SELECT GET_LOCK(?, 0)');
    $stmt->execute([$lock]);
    if ((int)$stmt->fetchColumn() !== 1) throw new RuntimeException('Another installer holds the database lock.');
    $stmt->closeCursor();

    $count = (int)$pdo->query('SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()')->fetchColumn();
    $count += (int)$pdo->query('SELECT COUNT(*) FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = DATABASE()')->fetchColumn();
    $count += (int)$pdo->query('SELECT COUNT(*) FROM information_schema.EVENTS WHERE EVENT_SCHEMA = DATABASE()')->fetchColumn();
    if ($count !== 0) throw new RuntimeException('Database is not empty; no schema changes were applied.');

    $sql = file_get_contents(dirname(__DIR__) . '/api/schema.sql');
    if ($sql === false || $sql === '') throw new RuntimeException('Baseline SQL is missing.');
    // MySQL DDL commits implicitly. Never claim this is an atomic transaction:
    // a failed installation must be inspected, then retried in a new empty DB.
    $pdo->exec($sql);
    $stmt = $pdo->prepare('INSERT INTO schema_baselines (version, sha256) VALUES (?, ?)');
    $stmt->execute(['2026-11-28', hash('sha256', $sql)]);
    echo "Baseline 2026-11-28 installed. Historical migrations are recorded; DB_AUTO_REPAIR should stay false.\n";
} catch (Throwable $e) {
    fwrite(STDERR, "Installation failed: {$e->getMessage()}\n");
    fwrite(STDERR, "If DDL started, partial tables may remain. Inspect them and retry in a new empty database.\n");
    exit(1);
} finally {
    if ($pdo !== null && $lock !== null) {
        $stmt = $pdo->prepare('SELECT RELEASE_LOCK(?)');
        $stmt->execute([$lock]);
    }
}
