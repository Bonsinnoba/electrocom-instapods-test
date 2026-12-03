<?php
// backend/reset_password.php
require_once __DIR__ . '/../app/db.php';
require_once __DIR__ . '/../app/security.php';

header('Content-Type: application/json');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'message' => 'Method Not Allowed']);
    exit;
}

$rawData = file_get_contents('php://input');
$data = json_decode($rawData, true);

$email = sanitizeInput($data['email'] ?? '');
$token = $data['token'] ?? '';
$newPassword = $data['password'] ?? '';

if (empty($email) || empty($token) || empty($newPassword)) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => 'All fields are required.']);
    exit;
}

if (strlen($newPassword) < 8) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => 'Password must be at least 8 characters long.']);
    exit;
}

try {
    $pdo->beginTransaction();
    $stmt=$pdo->prepare('SELECT id,token,attempts FROM password_resets WHERE email=? AND expires_at>NOW() ORDER BY id DESC LIMIT 1 FOR UPDATE');
    $stmt->execute([$email]);$resetRequest=$stmt->fetch(PDO::FETCH_ASSOC);
    $candidate='sha256:'.hash_hmac('sha256',(string)$token,$config['JWT_SECRET']);
    if (!$resetRequest || (int)$resetRequest['attempts']>=5 || !preg_match('/^\d{6}$/D',(string)$token) || !hash_equals($resetRequest['token'],$candidate)) {
        if($resetRequest)$pdo->prepare('UPDATE password_resets SET attempts=attempts+1 WHERE id=?')->execute([$resetRequest['id']]);
        $pdo->commit();http_response_code(400);echo json_encode(['success'=>false,'message'=>'Invalid or expired reset code. Request a new code if needed.']);exit;
    }
    // Update user password and mark as verified since they proved ownership
    $newHash = hashPassword($newPassword);
    $stmt = $pdo->prepare("UPDATE users SET password_hash = ?, auth_version=auth_version+1, login_attempts = 0, lockout_until = NULL, is_verified = 1, verification_code = NULL WHERE email = ?");
    $stmt->execute([$newHash, $email]);
    $pdo->prepare('UPDATE admin_pin_sessions SET revoked_at=NOW() WHERE user_id IN (SELECT id FROM users WHERE email=?)')->execute([$email]);
    $pdo->prepare('UPDATE refresh_tokens SET is_revoked=1,revoked_at=NOW() WHERE user_id IN (SELECT id FROM users WHERE email=?)')->execute([$email]);

    // Delete used token
    $stmt = $pdo->prepare("DELETE FROM password_resets WHERE email = ?");
    $stmt->execute([$email]);

    $pdo->commit();
    logger('ok', 'AUTH_RESET', "Password successfully reset for {$email}");

    echo json_encode([
        'success' => true,
        'message' => 'Password has been successfully reset. You can now log in.'
    ]);
} catch (PDOException $e) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    logger('error', 'PASSWORD_RESET', "Password reset failed for $email: " . $e->getMessage());
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Internal Server Error during password reset.']);
}
