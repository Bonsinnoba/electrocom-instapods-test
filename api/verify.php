<?php
// backend/verify.php
require_once __DIR__ . '/../app/db.php';
require_once __DIR__ . '/../app/security.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'message' => 'Method Not Allowed']);
    exit;
}

$rawData = file_get_contents('php://input');
$data = json_decode($rawData, true);

$userId = $data['user_id'] ?? null;
$code = $data['code'] ?? null;

if (!filter_var($userId,FILTER_VALIDATE_INT) || !is_string($code) || !preg_match('/^\d{6}$/D',$code)) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => 'User ID and verification code are required.']);
    exit;
}

checkRateLimit($pdo,10,600,'verification');
try {
    $pdo->beginTransaction();
    $stmt = $pdo->prepare("SELECT verification_code,verification_expires_at,verification_attempts,status,role,is_verified FROM users WHERE id = ? FOR UPDATE");
    $stmt->execute([$userId]);
    $user = $stmt->fetch();

    if (!$user) {
        $pdo->rollBack();
        http_response_code(404);
        echo json_encode(['success' => false, 'message' => 'User not found.']);
        exit;
    }

    if ($user['status']!=='Active' || $user['role']!=='customer' || $user['is_verified'] || !$user['verification_expires_at'] || strtotime($user['verification_expires_at'].' UTC')<=time() || (int)$user['verification_attempts']>=5 || !hash_equals((string)$user['verification_code'],'sha256:'.hash_hmac('sha256',$code,$config['JWT_SECRET']))) {
        $pdo->prepare('UPDATE users SET verification_attempts=verification_attempts+1 WHERE id=?')->execute([$userId]);$pdo->commit();
        http_response_code(400);
        echo json_encode(['success' => false, 'message' => 'Invalid verification code.']);
        exit;
    }

    // Mark as verified
    $stmt = $pdo->prepare("UPDATE users SET is_verified = 1, verification_code = NULL WHERE id = ?");
    $stmt->execute([$userId]);

    $pdo->commit();
    // Fetch full user for login session
    $stmt = $pdo->prepare("SELECT id, name, email, phone, address, level, level_name, avatar_text, profile_image, role, email_notif, push_notif, sms_tracking, theme FROM users WHERE id = ?");
    $stmt->execute([$userId]);
    $verifiedUser = $stmt->fetch();

    $token = generateToken($userId, $verifiedUser['role']);

    // Set HttpOnly Cookie for security
    $isProd = ($config['APP_ENV'] ?? 'production') === 'production';
    setcookie('ehub_session', $token, [
        'expires' => time() + (60 * 60 * 24),
        'path' => '/',
        'domain' => '',
        'secure' => $isProd ? true : (isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] === 'on'),
        'httponly' => true,
        'samesite' => $isProd ? 'Strict' : 'Lax'
    ]);

    logger('ok', 'AUTH_VERIFY', "User {$verifiedUser['email']} verified account successfully.");

    echo json_encode([
        'success' => true,
        'message' => 'Account verified successfully!',
        'data' => [
            'token' => $token,
            'user' => [
                'id' => (int)$verifiedUser['id'],
                'name' => $verifiedUser['name'],
                'email' => $verifiedUser['email'],
                'phone' => $verifiedUser['phone'],
                'address' => $verifiedUser['address'],
                'level' => (int)$verifiedUser['level'],
                'levelName' => $verifiedUser['level_name'],
                'avatar' => $verifiedUser['avatar_text'],
                'profileImage' => (strlen($verifiedUser['profile_image'] ?? '') > 50000) ? null : $verifiedUser['profile_image'],
                'role' => $verifiedUser['role'],
                'email_notif' => (bool)($verifiedUser['email_notif'] ?? true),
                'push_notif' => (bool)($verifiedUser['push_notif'] ?? true),
                'sms_tracking' => (bool)($verifiedUser['sms_tracking'] ?? true),
                'theme' => $verifiedUser['theme'] ?? 'blue'
            ]
        ]
    ]);
} catch (PDOException $e) {
    if($pdo->inTransaction())$pdo->rollBack();
    logger('error', 'VERIFY', "Verification failed for User ID ($userId): " . $e->getMessage());
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Internal Server Error during verification.']);
}
