<?php
if (!isset($config) || !is_array($config)) {
    $config = require_once __DIR__ . '/config.php';
}
$appEnv = $config['APP_ENV'] ?? 'production';
$allowedOrigins = $config['ALLOWED_ORIGINS'] ?? [];
$frontendUrl = $config['FRONTEND_URL'] ?? 'http://localhost:5174';

// The admin host accepts browser calls only from its own origin.
if(PHP_SAPI!=='cli' && !empty($config['ADMIN_APP_URL']) && !empty($config['APP_URL'])) {
    $host=strtolower($_SERVER['HTTP_HOST']??'');
    $admin=parse_url($config['ADMIN_APP_URL']);$store=parse_url($config['APP_URL']);
    $adminHost=strtolower($admin['host']??'').(isset($admin['port'])?':'.$admin['port']:'');
    $storeHost=strtolower($store['host']??'').(isset($store['port'])?':'.$store['port']:'');
    $expected=$host===$adminHost?rtrim($config['ADMIN_APP_URL'],'/'):($host===$storeHost?rtrim($config['APP_URL'],'/'):null);
    if($expected===null || (!empty($_SERVER['HTTP_ORIGIN']) && rtrim($_SERVER['HTTP_ORIGIN'],'/')!==$expected)) {
        http_response_code(403);header('Content-Type: application/json');echo json_encode(['success'=>false,'message'=>'Origin not allowed']);exit;
    }
    $allowedOrigins=[$expected];
}

// --- Handle CORS ---
$rawOrigin = $_SERVER['HTTP_ORIGIN'] ?? '';
$origin = rtrim($rawOrigin, '/');
// Support both http and https for localhost
$isLocalhost = $origin && preg_match('/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/', $origin);

if ($appEnv === 'development') {
    // In development, be permissive to all origins if one is sent,
    // otherwise fallback to a default local origin.
    $allowedOrigin = $rawOrigin ?: $frontendUrl;
    header("Access-Control-Allow-Origin: $allowedOrigin");
} else {
    // Production: Strict allowlist - only allow explicitly configured origins
    if (!$origin) {
        // Same-origin requests and non-browser clients may omit Origin entirely.
        // Do not emit ACAO when there is no cross-origin request to authorize.
    } elseif (in_array($origin, $allowedOrigins, true)) {
        header("Access-Control-Allow-Origin: $rawOrigin");
    } else {
        // In production, if origin is not in allowlist, reject the request
        http_response_code(403);
        header('Content-Type: application/json');
        echo json_encode(['success' => false, 'message' => 'Origin not allowed']);
        exit;
    }
}

header("Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS");
header("Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With, X-Session-Token, X-App-ID, x-app-id, X-CSRF-Token, x-csrf-token, Accept, Origin");
header("Access-Control-Allow-Credentials: true");
header("Access-Control-Max-Age: 86400"); // Cache preflight for 24h
header("Content-Type: application/json; charset=UTF-8");

// Security Headers
header("X-Content-Type-Options: nosniff");
header("X-Frame-Options: DENY");
header("Strict-Transport-Security: max-age=31536000");

if (isset($_SERVER["REQUEST_METHOD"]) && $_SERVER["REQUEST_METHOD"] === "OPTIONS") {
    header('Content-Type: application/json');
    http_response_code(200);
    exit;
}
