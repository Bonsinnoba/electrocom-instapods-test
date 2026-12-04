<?php
// Offline integration harness only. This file is copied over app/db.php in a
// temporary application, never loaded by the production application.
class OfflinePDO extends PDO
{
    private bool $mysql;
    public function __construct()
    {
        $dsn = getenv('ELECTROCOM_TEST_MYSQL_DSN');
        $this->mysql = $dsn !== false && $dsn !== '';
        parent::__construct($this->mysql ? $dsn : 'sqlite:' . dirname(__DIR__) . '/fixture.sqlite', $this->mysql ? 'root' : null);
        $this->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $this->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
        if ($this->mysql) $this->setAttribute(PDO::ATTR_EMULATE_PREPARES, false);
    }

    private function translate(string $sql): string
    {
        if ($this->mysql) return $sql;
        $sql = str_replace('ON DUPLICATE KEY UPDATE requests=requests+1','ON CONFLICT(bucket_key) DO UPDATE SET requests=requests+1',$sql);
        $sql = preg_replace('/\s+FOR UPDATE/i', '', $sql);
        if (preg_match('/^SHOW COLUMNS FROM orders$/i', trim($sql))) return "SELECT name AS Field FROM pragma_table_info('orders')";
        $sql = preg_replace('/TIMESTAMPDIFF\(HOUR,\s*(\w+),\s*(\w+)\)/i', '((julianday($2)-julianday($1))*24)', $sql);
        $sql = preg_replace("/DATE_SUB\((?:UTC_TIMESTAMP\(\)|NOW\(\)|CURDATE\(\)),\s*INTERVAL (\?|\d+) (MINUTE|HOUR|DAY)\)/i", "datetime('now', '-' || $1 || ' $2')", $sql);
        $sql = preg_replace('/TIMESTAMPDIFF\(SECOND,\s*(\w+),\s*UTC_TIMESTAMP\(\)\)/i', "CAST((julianday('now')-julianday($1))*86400 AS INTEGER)", $sql);
        $sql = str_replace('GREATEST(0,','MAX(0,',$sql);
        return str_ireplace(['UTC_TIMESTAMP()', 'NOW()'], ["datetime('now')", "datetime('now')"], $sql);
    }

    public function prepare(string $query, array $options = []): PDOStatement|false
    {
        return parent::prepare($this->translate($query), $options);
    }

    public function query(string $query, ?int $fetchMode = null, mixed ...$fetchModeArgs): PDOStatement|false
    {
        return $fetchMode === null ? parent::query($this->translate($query))
            : parent::query($this->translate($query), $fetchMode, ...$fetchModeArgs);
    }
}

$config = ['JWT_SECRET' => str_repeat('test-only-', 8), 'APP_ENV' => 'production', 'DB_AUTO_REPAIR' => false, 'PAYSTACK_SECRET' => 'offline', 'PASSWORD_PEPPER' => 'fixture-pepper', 'SMTP_HOST'=>'offline.invalid', 'SMTP_USER'=>'offline', 'SMTP_PASS'=>'offline', 'SMS_CLIENT_ID'=>'offline', 'SMS_CLIENT_SECRET'=>'offline'];
if(is_file(dirname(__DIR__).'/providers-disabled.flag')) foreach(['SMTP_HOST','SMTP_USER','SMTP_PASS','SMS_CLIENT_ID','SMS_CLIENT_SECRET'] as $key)$config[$key]='';
if(is_file(dirname(__DIR__).'/origin-policy.json'))$config=array_replace($config,json_decode(file_get_contents(dirname(__DIR__).'/origin-policy.json'),true));
$GLOBALS['config'] = $config;
$pdo = new OfflinePDO();
if (!function_exists('isDebugEnabled')) { function isDebugEnabled(): bool { return false; } }
if (!function_exists('logger')) { function logger(string $level, string $source, string $message) {} }
if (!function_exists('logApp')) { function logApp(...$args) {} }
require_once __DIR__ . '/security.php';
function sendResponse(bool $success, string $message, mixed $data = null, int $code = 200): never {
    http_response_code($code);
    echo json_encode(compact('success', 'message', 'data'));
    exit;
}

// cURL is deliberately disabled; no test can contact a payment gateway.
define('CURLOPT_URL', 1);
define('CURLOPT_RETURNTRANSFER', 2);
define('CURLOPT_HTTPHEADER', 3);
define('CURLOPT_TIMEOUT', 4);
define('CURLOPT_CONNECTTIMEOUT', 5);
function curl_init($url = null) { return (object)['url'=>$url]; }
function curl_setopt(...$args) { return true; }
function curl_exec($handle) {
    global $pdo;
    if(($handle->url??'')==='https://api.paystack.co/refund/9001')return json_encode(['status'=>true,'data'=>['id'=>9001,'currency'=>'GHS','amount'=>7500,'status'=>'processed']]);
    if(($handle->url??'')==='https://api.paystack.co/refund'){file_put_contents(dirname(__DIR__).'/refund-calls.log',"call\n",FILE_APPEND);$mode=@file_get_contents(dirname(__DIR__).'/refund-mode.txt');return $mode==='uncertain'?'':json_encode($mode==='reject'?['status'=>false,'message'=>'Rejected']:['status'=>true,'data'=>['id'=>9001,'status'=>'pending']]);}
    $payment = $pdo->query('SELECT * FROM test_gateway')->fetch();
    return json_encode(['status' => true, 'data' => ['status' => 'success', 'amount' => (int)$payment['amount'], 'currency' => $payment['currency']]]);
}
function curl_error($handle) { return ''; }
function curl_close($handle) {}

foreach(['CURLOPT_POST'=>20,'CURLOPT_POSTFIELDS'=>21,'CURLINFO_HTTP_CODE'=>22] as $name=>$value)if(!defined($name))define($name,$value);
function curl_setopt_array($handle,$options){return true;}
function curl_getinfo($handle,$option){return @file_get_contents(dirname(__DIR__).'/refund-mode.txt')==='reject'?400:200;}
