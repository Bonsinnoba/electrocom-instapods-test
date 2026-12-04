<?php
// backend/social_auth_exchange.php
// Exchanges an opaque social_auth code for the actual JWT token.
// Uses file-based storage (not PHP sessions) so the code is readable
// regardless of cross-origin session continuity issues.

require __DIR__ . '/../app/cors_middleware.php';
require_once __DIR__.'/../app/db.php';require_once __DIR__.'/../app/security.php';require_once __DIR__.'/../app/storefront_sessions.php';
interfaceRequestAllowed('storefront');

header('Content-Type: application/json');

// Enable error reporting for debugging
error_reporting(E_ALL);
ini_set('display_errors', 0);
ini_set('log_errors', 1);
ini_set('error_log', __DIR__ . '/social_exchange_error.log');

try {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        http_response_code(405);
        echo json_encode(['success' => false, 'message' => 'Method Not Allowed']);
        exit;
    }

    $input = json_decode(file_get_contents('php://input'), true);
    $opaqueCode = trim($input['code'] ?? '');

    if (!$opaqueCode || !ctype_xdigit($opaqueCode) || strlen($opaqueCode) !== 32) {
        error_log("Invalid code format: " . ($opaqueCode ? substr($opaqueCode, 0, 8) . '...' : 'empty'));
        http_response_code(400);
        echo json_encode(['success' => false, 'message' => 'Code is required']);
        exit;
    }

    require_once __DIR__.'/../app/social_codes.php';
    $authData=updateSocialCodes(function(&$codes) use($opaqueCode,$pdo) {
        $result=$codes[$opaqueCode]??null;$cookie=$_COOKIE[refreshCookieName('storefront')]??null;
        if(!$result || !is_string($cookie))return null;
        $q=$pdo->prepare('SELECT id FROM storefront_sessions WHERE id=? AND user_id=? AND refresh_hash=?');
        $q->execute([$result['session_id']??'',(int)($result['user']['id']??0),hashRefreshToken($cookie)]);
        $id=$q->fetchColumn();
        if(!$id || !readStorefrontSession($pdo,(int)$result['user']['id'],$id,false))return null;
        unset($codes[$opaqueCode]);return $result;
    });
    if(!$authData) {http_response_code(400);echo json_encode(['success'=>false,'message'=>'Invalid or expired code']);exit;}
    header('Cache-Control: no-store');
    // Return the token and user data
    echo json_encode([
        'success' => true,
        'data' => [
            'token' => $authData['token'],
            'storefront_session' => $authData['storefront_session']??null,
            'user'  => $authData['user']
        ]
    ]);
} catch (Exception $e) {
    error_log("Social auth exchange exception: " . $e->getMessage());
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Internal server error']);
}
