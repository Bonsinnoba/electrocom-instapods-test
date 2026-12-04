<?php
$_SERVER["HTTP_HOST"]=parse_url(getenv("APP_URL"),PHP_URL_HOST);
require_once "/srv/electrocom/app/db.php";
require_once "/srv/electrocom/app/security.php";
$name = (string) $pdo->query("SELECT DATABASE()")->fetchColumn();
if (!preg_match('/^electrocom_session_qa_[a-f0-9]{10}$/D', $name)) {
    throw new RuntimeException("Disposable database required");
}
$pdo->exec(
    "CREATE TABLE users(id INT PRIMARY KEY,name VARCHAR(100),email VARCHAR(255),role VARCHAR(30),status VARCHAR(30),auth_version INT DEFAULT 0);INSERT INTO users VALUES(1,'Synthetic Session','session@example.invalid','customer','Active',0);CREATE TABLE refresh_tokens(id INT AUTO_INCREMENT PRIMARY KEY,user_id INT,token_hash CHAR(64) UNIQUE,device_fingerprint VARCHAR(255),ip_address VARCHAR(100),user_agent TEXT,expires_at DATETIME,last_used_at DATETIME,is_revoked INT DEFAULT 0,revoked_at DATETIME,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)",
);
$pdo->exec(file_get_contents('/srv/electrocom/tools/storefront_session_schema.sql'));
$pdo->exec('CREATE TABLE admin_pin_sessions(id CHAR(64) PRIMARY KEY,user_id INT,refresh_hash CHAR(64))');
require_once '/srv/electrocom/app/storefront_sessions.php';
$refresh = generateRefreshToken();
storeRefreshToken(
    $pdo,
    1,
    $refresh,
    null,
    "127.0.0.1",
    "Synthetic concurrency test",
);
createStorefrontSession($pdo,1,$refresh);
$code =
    '$_SERVER["HTTP_HOST"]=parse_url(getenv("APP_URL"),PHP_URL_HOST);require_once "/srv/electrocom/app/db.php";require_once "/srv/electrocom/app/security.php";$_SERVER["HTTP_HOST"]=parse_url($config["APP_URL"],PHP_URL_HOST);$_SERVER["REQUEST_METHOD"]="POST";$_SERVER["HTTP_X_APP_ID"]="storefront";$_COOKIE[refreshCookieName("storefront")]=' .
    var_export($refresh, true) .
    ';require "/srv/electrocom/api/refresh.php";';
$processes = [];
for ($i = 0; $i < 2; $i++) {
    $pipes = [];
    $p = proc_open(
        [PHP_BINARY, "-r", $code],
        [
            0 => ["file", "/dev/null", "r"],
            1 => ["pipe", "w"],
            2 => ["pipe", "w"],
        ],
        $pipes,
    );
    $processes[] = [$p, $pipes];
}
$success = 0;
$denied = 0;
foreach ($processes as [$p, $pipes]) {
    $response = json_decode(stream_get_contents($pipes[1]), true);
    $errors = stream_get_contents($pipes[2]);
    fclose($pipes[1]);
    fclose($pipes[2]);
    proc_close($p);
    if (($response["success"] ?? null) === true) {
        $success++;
    } elseif (($response["success"] ?? null) === false) {
        $denied++;
    } else {
        throw new RuntimeException("No valid refresh response");
    }
}
if ($success !== 1 || $denied !== 1) {
    throw new RuntimeException("Refresh replay produced multiple successors");
}
if (
    (int) $pdo
        ->query("SELECT COUNT(*) FROM refresh_tokens WHERE is_revoked=0")
        ->fetchColumn() !== 1
) {
    throw new RuntimeException("Multiple active refresh successors");
}
echo "Native concurrent refresh: one successor, one rejected replay; passed.\n";
