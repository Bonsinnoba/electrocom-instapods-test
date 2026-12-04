<?php
// backend/refresh.php
// Refresh Token Endpoint - exchanges refresh token for new access token

require __DIR__ . '/../app/cors_middleware.php';
require_once __DIR__ . '/../app/db.php';
require_once __DIR__ . '/../app/security.php';
require_once __DIR__ . '/../app/brand_settings.php';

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

// Get refresh token from cookie — prefer the new app-specific cookie, but fall
// back to the old shared cookie name so sessions started before this change
// (single 'ehub_refresh_token' cookie for both apps) don't get force-logged-out.
$refreshToken = $_COOKIE[$cookieName] ?? (empty($config['ADMIN_APP_URL']) ? ($_COOKIE['ehub_refresh_token']??null) : null);

if (!$refreshToken) {
    http_response_code(401);
    echo json_encode(['success' => false, 'message' => 'Refresh token not found']);
    exit;
}

try {
    require_once __DIR__ . '/../app/site_policy.php';
    $sessionTimeoutMinutes = eh_fixed_site_settings()['sessionTimeout'];
    // Enforced by the backend independently of the browser idle timer.
    $idleWindowSeconds = ($appId === 'admin') ? ($sessionTimeoutMinutes * 60) : null;

    // Verify refresh token and get user_id
    $userId = verifyRefreshToken($pdo, $refreshToken, $idleWindowSeconds);
    
    if (!$userId) {
        http_response_code(401);
        echo json_encode(['success' => false, 'message' => 'Invalid or expired refresh token']);
        exit;
    }
    
    // Get user info to generate new access token
    $stmt = $pdo->prepare("SELECT id, name, email, role, status FROM users WHERE id = ?");
    $stmt->execute([$userId]);
    $user = $stmt->fetch(PDO::FETCH_ASSOC);
    
    if (!$user) {
        http_response_code(401);
        echo json_encode(['success' => false, 'message' => 'User not found']);
        exit;
    }
    
    // Check if user account is active
    if (in_array($user['status'],['Suspended','Deleted','Purged'],true)) {
        http_response_code(403);
        echo json_encode(['success' => false, 'message' => 'Account is suspended or deleted']);
        exit;
    }
    
    require_once __DIR__ . '/../app/admin_pin_sessions.php';
    $adminSession = null;$adminSid = null;
    $bound=$pdo->prepare('SELECT id FROM admin_pin_sessions WHERE refresh_hash=? AND user_id=?');$bound->execute([hash('sha256',$refreshToken),$userId]);$boundSid=$bound->fetchColumn();
    if($appId==='admin'){
        require_once __DIR__.'/../app/staff_access.php';staffAccessEnforce($pdo,(int)$userId,$user['role']);
        if(!adminInterfaceRole($user['role']))sendResponse(false,'Staff access is required.',null,403);
        $adminSid=$boundSid?:null;$adminSession=readAdminPinSession($pdo,$userId,$adminSid,true);
    }elseif($boundSid){sendResponse(false,'Sign in to the storefront separately to renew this session.',null,401);}
    // Generate new access token (15 minutes)
    $storefrontSession=null;
    require_once __DIR__.'/../app/storefront_sessions.php';
    
    // Optional: Rotate refresh token (generate new one, revoke old)
    // This is a security best practice - if a refresh token is stolen, it can only be used once
    $newRefreshToken = generateRefreshToken();
    $ipAddress = getClientIP();
    $userAgent = $headers['User-Agent'] ?? $_SERVER['HTTP_USER_AGENT'] ?? '';
    
    // Get device fingerprint if available
    $deviceFingerprint = null;
    if (in_array($user['role'], ['admin', 'staff']) && function_exists('generateDeviceFingerprint')) {
        $deviceFingerprint = generateDeviceFingerprint();
    }
    
    // Store new refresh token and revoke old one
    try {
        $pdo->beginTransaction();
        $refreshLock=$pdo->prepare('SELECT is_revoked,expires_at FROM refresh_tokens WHERE token_hash=? FOR UPDATE');
        $refreshLock->execute([hashRefreshToken($refreshToken)]);$freshToken=$refreshLock->fetch(PDO::FETCH_ASSOC);
        if (!$freshToken || $freshToken['is_revoked'] || strtotime($freshToken['expires_at'].' UTC') <= time()) {
            $pdo->rollBack();http_response_code(401);echo json_encode(['success'=>false,'message'=>'Session renewal already used.']);exit;
        }
        if ($adminSid) {
            $lock=$pdo->prepare('SELECT refresh_hash,revoked_at,expires_at FROM admin_pin_sessions WHERE id=? FOR UPDATE');$lock->execute([$adminSid]);$fresh=$lock->fetch(PDO::FETCH_ASSOC);
            if (!$fresh || $fresh['revoked_at'] || !hash_equals($fresh['refresh_hash'],hash('sha256',$refreshToken)) || strtotime($fresh['expires_at'].' UTC')<=time()) { $pdo->rollBack();adminSessionError('ADMIN_SESSION_EXPIRED','Session renewal changed. Sign in again.',401); }
        }
        if($appId==='storefront') {
            $q=$pdo->prepare('SELECT id FROM storefront_sessions WHERE refresh_hash=? AND user_id=?');$q->execute([hashRefreshToken($refreshToken),$userId]);
            $storefrontSession=readStorefrontSession($pdo,$userId,$q->fetchColumn()?:null,true,true);
        }
        storeRefreshToken($pdo, $user['id'], $newRefreshToken, $deviceFingerprint, $ipAddress, $userAgent);
        revokeRefreshToken($pdo, $refreshToken);
        if ($adminSid) $pdo->prepare('UPDATE admin_pin_sessions SET refresh_hash=? WHERE id=? AND refresh_hash=?')->execute([hash('sha256',$newRefreshToken),$adminSid,hash('sha256',$refreshToken)]);
        if($storefrontSession) {
            $pdo->prepare('UPDATE storefront_sessions SET refresh_hash=? WHERE id=? AND refresh_hash=?')->execute([hashRefreshToken($newRefreshToken),$storefrontSession['id'],hashRefreshToken($refreshToken)]);
            $pdo->prepare('UPDATE refresh_tokens SET expires_at=? WHERE token_hash=?')->execute([$storefrontSession['expires_at'],hashRefreshToken($newRefreshToken)]);
        }
        $newAccessToken=generateAccessToken((int)$userId,$user['role'],$adminSid,$appId,$storefrontSession['id']??null);
        $pdo->commit();
        
        // Set new refresh token cookie under the app-specific name
        $isProd = ($config['APP_ENV'] ?? 'production') === 'production';
        // Use null for domain to allow browser default behavior (fixes cross-port cookie issues in dev)
        $cookieDomain = $isProd ? '' : null;
        $cookieOptions = [
            'path' => '/',
            'domain' => $cookieDomain,
            'secure' => $isProd ? true : (isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] === 'on'),
            'httponly' => true,
            'samesite' => $isProd ? 'Strict' : 'Lax'
        ];
        setcookie($cookieName, $newRefreshToken, $cookieOptions + ['expires' => $adminSession ? strtotime($adminSession['expires_at'].' UTC') : strtotime($storefrontSession['expires_at'].' UTC')]); // 7 days
        // Clear the old shared cookie now that this session has migrated to the app-specific one
        setcookie('ehub_refresh_token', '', $cookieOptions + ['expires' => time() - 3600]);
    } catch (Exception $e) {
        error_log("Failed to rotate refresh token: " . $e->getMessage());
        if ($pdo->inTransaction()) $pdo->rollBack();
        http_response_code(503);echo json_encode(['success'=>false,'message'=>'Unable to renew session. Please retry.']);exit;
    }
    
    logger('ok', 'AUTH', "Token refreshed for user ID: {$userId}");
    
    echo json_encode([
        'success' => true,
        'message' => 'Token refreshed successfully',
        'data' => [
            'access_token' => $newAccessToken,
            'user' => $user,
            'storefront_session' => $storefrontSession ? storefrontSessionView($storefrontSession) : null,
            'admin_session' => $adminSession ? adminPinSessionView($adminSession) : null
        ]
    ]);
    
} catch (PDOException $e) {
    error_log("Refresh token error: " . $e->getMessage());
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Internal Server Error']);
}
