<?php
require_once __DIR__ . '/../app/cors_middleware.php';
require_once __DIR__ . '/../app/security.php';
require_once __DIR__ . '/../app/db.php';

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'message' => 'Method Not Allowed']);
    exit;
}

$headers = function_exists('getallheaders') ? getallheaders() : [];
$appId = requestAppId();
if(!in_array($appId,['admin','storefront'],true))sendResponse(false,'Invalid application.',null,400);
interfaceRequestAllowed($appId);
$cookieName = refreshCookieName($appId);

// Get the refresh token from cookie — app-specific first, legacy shared name as fallback
$refreshToken = $_COOKIE[$cookieName] ?? (empty($config['ADMIN_APP_URL']) ? ($_COOKIE['ehub_refresh_token']??null) : null);

// Revoke access and refresh credentials atomically. A storage failure is not success.
try {
    $userId=authenticate($pdo,false);
    $pdo->beginTransaction();
    if(!empty($GLOBALS['storefront_session']['id']))$pdo->prepare('UPDATE storefront_sessions SET revoked_at=NOW() WHERE id=?')->execute([$GLOBALS['storefront_session']['id']]);
    if($refreshToken) {
        revokeRefreshToken($pdo,$refreshToken);
        $pdo->prepare('UPDATE storefront_sessions SET revoked_at=NOW() WHERE refresh_hash=?')->execute([hashRefreshToken($refreshToken)]);
        $pdo->prepare('UPDATE admin_pin_sessions SET revoked_at=NOW() WHERE refresh_hash=?')->execute([hash('sha256',$refreshToken)]);
    }
    $auth=$headers['Authorization'] ?? $headers['authorization'] ?? '';
    $access=preg_match('/^Bearer\s+(\S+)$/D',$auth,$match) ? $match[1] : ($_COOKIE[$appId==='admin'?'ehub_admin_session':'ehub_store_session'] ?? $_COOKIE['ehub_session'] ?? null);
    if($userId && is_string($access)) {
        $parts=explode('.',$access);$claims=json_decode(base64_decode(strtr($parts[1],'-_','+/')),true);
        $pdo->prepare('INSERT INTO revoked_tokens (token_signature,user_id,expires_at) VALUES (?,?,?)')->execute([$parts[2],$userId,gmdate('Y-m-d H:i:s',$claims['exp'])]);
    }
    $pdo->commit();
} catch(Throwable $e) {
    if($pdo->inTransaction())$pdo->rollBack();
    error_log('Logout revocation unavailable');http_response_code(503);echo json_encode(['success'=>false,'message'=>'Unable to revoke session. Retry logout.']);exit;
}

// Clear the refresh token cookies — SameSite must match the one used when set.
// Clear both the app-specific cookie and the legacy shared one, in case this
// session hasn't migrated off the old shared cookie yet.
$isProd = ($config['APP_ENV'] ?? 'production') === 'production';
// Use null for domain to allow browser default behavior (fixes cross-port cookie issues in dev)
$cookieDomain = $isProd ? '' : null;
$cookieOptions = [
    'expires'  => time() - 3600,
    'path'     => '/',
    'domain'   => $cookieDomain,
    'secure'   => $isProd ? true : (isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] === 'on'),
    'httponly' => true,
    'samesite' => $isProd ? 'Strict' : 'Lax'
];
setcookie($cookieName, '', $cookieOptions);
setcookie('ehub_refresh_token', '', $cookieOptions);

// Clear the HttpOnly session cookie (legacy)
clearSession();

header('Content-Type: application/json');
echo json_encode(['success' => true, 'message' => 'Logged out successfully']);
exit;
