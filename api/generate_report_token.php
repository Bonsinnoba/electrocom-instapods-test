<?php
/**
 * generate_report_token.php
 * Generates a short-lived, one-time use download token for the staff report.
 */

require __DIR__ . '/../app/cors_middleware.php';
require __DIR__ . '/../app/db.php';
require __DIR__ . '/../app/security.php';

header('Content-Type: application/json');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'message' => 'Method not allowed.']);
    exit;
}

try {
    $userId = authenticate($pdo);
    $userRole = getUserRole($userId, $pdo);
    
    $allowedRoles = ['super', 'store_manager', 'accountant'];
    if (!in_array($userRole, $allowedRoles, true)) {
        http_response_code(403);
        echo json_encode(['success' => false, 'message' => 'Forbidden: Insufficient permissions.']);
        exit;
    }
    
    $token = bin2hex(random_bytes(16));
    $tokenFile = __DIR__ . '/data/report_tokens.json';
    
    if (!is_dir(__DIR__ . '/data')) {
        mkdir(__DIR__ . '/data', 0755, true);
    }
    
    $tokens = [];
    {
        $tokenHandle=fopen($tokenFile,'c+');if(!$tokenHandle||!flock($tokenHandle,LOCK_EX))throw new RuntimeException('Download token store unavailable');
        $tokens = json_decode(stream_get_contents($tokenHandle), true) ?: [];
    }
    
    // Clean expired tokens dynamically
    $now = time();
    $activeTokens = [];
    foreach ($tokens as $t => $meta) {
        if (isset($meta['expires_at']) && $meta['expires_at'] > $now) {
            $activeTokens[$t] = $meta;
        }
    }
    
    // Add new token (valid for 90 seconds)
    $activeTokens[$token] = [
        'user_id' => $userId,
        'admin_sid' => $GLOBALS['admin_pin_session']['id'] ?? null,
        'role' => $userRole,
        'expires_at' => $now + 90
    ];
    
    $json=json_encode($activeTokens,JSON_THROW_ON_ERROR);rewind($tokenHandle);if(!ftruncate($tokenHandle,0)||fwrite($tokenHandle,$json)!==strlen($json)||!fflush($tokenHandle))throw new RuntimeException('Download token store unavailable');flock($tokenHandle,LOCK_UN);fclose($tokenHandle);
    
    echo json_encode(['success' => true, 'dl_token' => $token]);
} catch (Exception $e) {
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Unable to create download. Please retry.']);
}
