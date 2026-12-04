<?php
ini_set('display_errors', 0);
ini_set('display_startup_errors', 0);
error_reporting(E_ALL);
/**
 * Configuration Loader
 * Loads environment variables from .env using phpdotenv and 
 * provides a unified $config array for backward compatibility.
 */

require_once __DIR__ . '/vendor/autoload.php';

use Dotenv\Dotenv;

// Hosts commonly omit E from variables_order. Read process/SAPI variables even
// when PHP has not populated $_ENV; new settings need no second key registry.
if (!function_exists('eh_env_value')) {
    function eh_env_value(string $key): mixed
    {
        $value = $_ENV[$key] ?? $_SERVER[$key] ?? getenv($key);
        return $value === false ? null : $value;
    }
}

// Initialize Dotenv
// In production, environment variables are set on the pod and should take precedence.
// Select the matching file when deployment variables are not available.
$runtimeEnv = eh_env_value('APP_ENV') ?? $_SERVER['APP_ENV'] ?? getenv('APP_ENV') ?: '';
$dbHost = eh_env_value('DB_HOST') ?? $_SERVER['DB_HOST'] ?? getenv('DB_HOST') ?: '';
$dbPass = eh_env_value('DB_PASS') ?? $_SERVER['DB_PASS'] ?? getenv('DB_PASS') ?: '';

// Keep process-level deployment variables available to the existing config map.
foreach (['APP_ENV', 'DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASS', 'DB_NAME', 'DB_SSL', 'DB_AUTO_REPAIR'] as $key) {
    if (array_key_exists($key, $_ENV)) {
        continue;
    }

    $value = $_SERVER[$key] ?? getenv($key);
    if ($value !== false && $value !== null) {
        $_ENV[$key] = $value;
    }
}

// Debug: Show initial $_ENV state
if (empty($dbHost) || empty($dbPass) || $dbHost === 'localhost') {
    $envFiles = strtolower((string)$runtimeEnv) === 'production'
        ? ['.env.production', '.env']
        : ['.env', '.env.production'];

    foreach ($envFiles as $envFile) {
        $candidatePaths = [
            __DIR__ . '/' . $envFile,
            dirname(__DIR__) . '/' . $envFile
        ];

        foreach ($candidatePaths as $fullPath) {
            if (is_file($fullPath)) {
                try {
                    $dotenv = Dotenv::createImmutable(dirname($fullPath), basename($fullPath));
                    $dotenv->load();
                    break 2;
                } catch (Exception $e) {
                    error_log("config.php: unable to load $fullPath: " . $e->getMessage());
                }
            }
        }
    }
}

// Never prepend PHP warnings/notices to JSON responses in production.
if (strtolower((string)(eh_env_value('APP_ENV') ?? $runtimeEnv)) === 'production') {
    ini_set('display_errors', 0);
    ini_set('display_startup_errors', 0);
}

// Map environment variables to the $config array
$config = [
    'APP_ENV'             => eh_env_value('APP_ENV') ?? 'production',
    'ADMIN_APP_URL'       => eh_env_value('ADMIN_APP_URL') ?? '',
    'APP_URL'             => eh_env_value('APP_URL') ?? '',
    'FRONTEND_URL'        => eh_env_value('FRONTEND_URL') ?? null,
    
    // Site Identity
    'SITE_NAME'           => eh_env_value('SITE_NAME') ?? 'ElectroCom',
    'SITE_EMAIL'          => eh_env_value('SITE_EMAIL') ?? 'support@electrocom.com',
    'PHONE1'              => eh_env_value('PHONE1') ?? '',
    'PHONE2'              => eh_env_value('PHONE2') ?? '',
    'WHATSAPP'            => eh_env_value('WHATSAPP') ?? '',
    
    // Site Assets
    'SITE_LOGO_URL'       => eh_env_value('SITE_LOGO_URL') ?? '',
    'FAVICON_URL'         => eh_env_value('FAVICON_URL') ?? '',
    
    // Database - Aiven MySQL defaults for production
    'DB_HOST'             => eh_env_value('DB_HOST') ?? 'electrocom-test-db-ivenbalika123-0bee.h.aivencloud.com',
    'DB_PORT'             => eh_env_value('DB_PORT') ?? 16052,
    'DB_USER'             => eh_env_value('DB_USER') ?? 'avnadmin',
    'DB_PASS'             => eh_env_value('DB_PASS') ?? '',
    'DB_NAME'             => eh_env_value('DB_NAME') ?? 'defaultdb',
    'DB_SSL'              => filter_var(eh_env_value('DB_SSL') ?? true, FILTER_VALIDATE_BOOLEAN),
    'DB_AUTO_REPAIR'      => filter_var(eh_env_value('DB_AUTO_REPAIR') ?? false, FILTER_VALIDATE_BOOLEAN),
    
    // Security & Encryption
    'JWT_SECRET'          => eh_env_value('JWT_SECRET') ?? '',
    'PASSWORD_PEPPER'     => eh_env_value('PASSWORD_PEPPER') ?? '',
    'DATA_ENCRYPTION_KEY' => eh_env_value('DATA_ENCRYPTION_KEY') ?? '',
    
    // Payment: Paystack
    'PAYSTACK_SECRET'     => eh_env_value('PAYSTACK_SECRET') ?? '',
    
    // Social Login: Google
    'GOOGLE_CLIENT_ID'     => eh_env_value('GOOGLE_CLIENT_ID') ?? '',
    'GOOGLE_CLIENT_SECRET' => eh_env_value('GOOGLE_CLIENT_SECRET') ?? '',
    'GOOGLE_REDIRECT'      => eh_env_value('GOOGLE_REDIRECT') ?? '',
    
    // Social Login: Github
    'GITHUB_CLIENT_ID'     => eh_env_value('GITHUB_CLIENT_ID') ?? '',
    'GITHUB_CLIENT_SECRET' => eh_env_value('GITHUB_CLIENT_SECRET') ?? '',
    'GITHUB_REDIRECT'      => eh_env_value('GITHUB_REDIRECT') ?? '',
    
    // Notification: Email
    'EMAIL_PROVIDER'    => eh_env_value('EMAIL_PROVIDER') ?? 'smtp',
    'EMAIL_QUEUE_ENABLED' => filter_var(eh_env_value('EMAIL_QUEUE_ENABLED') ?? true, FILTER_VALIDATE_BOOLEAN),
    'EMAIL_MAX_ATTEMPTS'  => (int)(eh_env_value('EMAIL_MAX_ATTEMPTS') ?? 5),
    'EMAIL_SMTP_ENABLED'    => filter_var(eh_env_value('EMAIL_SMTP_ENABLED') ?? true, FILTER_VALIDATE_BOOLEAN),
    'EMAIL_MAILGUN_ENABLED' => filter_var(eh_env_value('EMAIL_MAILGUN_ENABLED') ?? false, FILTER_VALIDATE_BOOLEAN),
    'EMAIL_SENDGRID_ENABLED'=> filter_var(eh_env_value('EMAIL_SENDGRID_ENABLED') ?? false, FILTER_VALIDATE_BOOLEAN),
    'MAIL_FROM_NAME'      => eh_env_value('MAIL_FROM_NAME') ?? 'ElectrCom',
    'MAIL_FROM'       => eh_env_value('MAIL_FROM') ?? '',
    'SMTP_HOST'       => eh_env_value('SMTP_HOST') ?? '',
    'SMTP_PORT'       => (int)(eh_env_value('SMTP_PORT') ?? 587),
    'SMTP_USER'       => eh_env_value('SMTP_USER') ?? '',
    'SMTP_PASS'       => eh_env_value('SMTP_PASS') ?? '',
    'SMTP_ENCRYPTION' => eh_env_value('SMTP_ENCRYPTION') ?? 'tls',
    'MAILGUN_API_KEY' => eh_env_value('MAILGUN_API_KEY') ?? '',
    'MAILGUN_DOMAIN'  => eh_env_value('MAILGUN_DOMAIN') ?? '',
    'MAILGUN_REGION'  => eh_env_value('MAILGUN_REGION') ?? 'us',
    'SENDGRID_API_KEY' => eh_env_value('SENDGRID_API_KEY') ?? '',
    
    // Notification: SMS (Hubtel)
    'SMS_CLIENT_ID'     => eh_env_value('SMS_CLIENT_ID') ?? '',
    'SMS_CLIENT_SECRET' => eh_env_value('SMS_CLIENT_SECRET') ?? '',
    'SMS_FROM'          => eh_env_value('SMS_FROM') ?? '',
    'SMS_API_URL'       => eh_env_value('SMS_API_URL') ?? '',
    
    // Business Logic
    'ELITE_THRESHOLD' => (int)(eh_env_value('ELITE_THRESHOLD') ?? 500),
    'VIP_THRESHOLD'   => (int)(eh_env_value('VIP_THRESHOLD') ?? 2000),

    // File storage: 'local' (default, writes to api/uploads/) or 's3' /
    // 'b2' (any S3-compatible object storage - Backblaze B2, real AWS S3,
    // Cloudflare R2, DigitalOcean Spaces). See app/storage.php.
    'STORAGE_DRIVER'      => eh_env_value('STORAGE_DRIVER') ?? 'local',
    'STORAGE_ENDPOINT'    => eh_env_value('STORAGE_ENDPOINT') ?? '',    // e.g. https://s3.us-west-002.backblazeb2.com
    'STORAGE_BUCKET'      => eh_env_value('STORAGE_BUCKET') ?? '',
    'STORAGE_REGION'      => eh_env_value('STORAGE_REGION') ?? '',      // e.g. us-west-002
    'STORAGE_ACCESS_KEY'  => eh_env_value('STORAGE_ACCESS_KEY') ?? '',
    'STORAGE_SECRET_KEY'  => eh_env_value('STORAGE_SECRET_KEY') ?? '',
    'STORAGE_PUBLIC_URL'  => eh_env_value('STORAGE_PUBLIC_URL') ?? '',  // e.g. https://f002.backblazeb2.com/file/my-bucket

    // Complex Types (Parsed from comma-separated strings with quotes stripped)
    'ALLOWED_ORIGINS'     => array_filter(array_map(function($val) { return trim($val, " \t\n\r\0\x0B\"'"); }, explode(',', eh_env_value('ALLOWED_ORIGINS') ?? ''))),
    'ALLOWED_IMAGE_BASES' => array_filter(array_map(function($val) { return trim($val, " \t\n\r\0\x0B\"'"); }, explode(',', eh_env_value('ALLOWED_IMAGE_BASES') ?? ''))),
];

// --- Critical secret validation ---
// JWT_SECRET signs and verifies every session token in the app. Every place
// that uses it (security.php) previously fell back to an empty string via
// `?? ''` if the env var was ever missing - meaning a botched deploy or a
// dropped env var wouldn't break the site, it would silently keep issuing
// and verifying tokens signed with an empty-string HMAC key, which anyone
// can replicate. That's a full auth bypass that looks like a healthy site.
// Fail loudly here instead, at the one place ~every request already loads.
if (empty($config['JWT_SECRET']) || strlen($config['JWT_SECRET']) < 32) {
    error_log('FATAL: JWT_SECRET is missing or too short (need 32+ chars). Refusing to start - see api/config.php.');
    http_response_code(500);
    header('Content-Type: application/json');
    echo json_encode(['error' => 'Server configuration error. Please contact support.']);
    exit;
}

// Provide global access if needed
$GLOBALS['config'] = $config;

return $config;
