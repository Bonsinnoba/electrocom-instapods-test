<?php
require_once __DIR__ . '/../app/db.php';
require_once __DIR__ . '/../app/security.php';
header('Content-Type: application/json');

// Increase limits for potentially large profile image payloads
ini_set('memory_limit', '128M');
set_time_limit(60);

$rawData = file_get_contents('php://input');

// Accept JSON POST payload
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'message' => 'Method Not Allowed']);
    exit;
}

// Use native security middleware to validate Bearer token
$userId = authenticate($pdo);
if (!$userId) {
    http_response_code(401);
    echo json_encode(['success' => false, 'message' => 'Unauthorized: Invalid token']);
    exit;
}

$data = json_decode($rawData, true);

if (!$data) {
    echo json_encode(['success' => false, 'message' => 'Invalid JSON payload.']);
    exit;
}

try {
    // Collect specific fields that are allowed to be updated natively by user
    $updates = [];
    $params = [];

    if (isset($data['name'])) {
        $cleanName = sanitizeInput($data['name']);
        $updates[] = "name = ?";
        $params[] = $cleanName;
        
        $updates[] = "avatar_text = ?";
        $params[] = generateInitials($cleanName);
    }

    if (isset($data['email'])) {
        // Enforce basic validation check for email
        $email = sanitizeInput($data['email']);
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            echo json_encode(['success' => false, 'message' => 'Invalid email format.']);
            exit;
        }
        
        // Require password confirmation for email changes (critical action)
        $password = validateString($data['password'] ?? '');
        if (empty($password)) {
            echo json_encode(['success' => false, 'message' => 'Password confirmation is required to change your email.']);
            exit;
        }
        
        if (!verifyReauthentication($pdo, $userId, $password, false)) {
            echo json_encode(['success' => false, 'message' => 'Invalid password. Email change requires password confirmation.']);
            exit;
        }
        
        $updates[] = "email = ?";
        $params[] = $email;
    }

    if (isset($data['phone'])) {
        $updates[] = "phone = ?";
        $params[] = sanitizeInput($data['phone']);
    }

    if (isset($data['address'])) {
        $updates[] = "address = ?";
        $params[] = sanitizeInput($data['address']);
    }

    if (isset($data['region'])) {
        $updates[] = "region = ?";
        $params[] = sanitizeInput($data['region']);
    }

    if (isset($data['profileImage'])) {
        $image=$data['profileImage'];
        if (!is_string($image) || strlen($image)>7500000) sendResponse(false,'Profile image is invalid or too large.',null,400);
        if ($image!=='') {
            if (!preg_match('~^data:image/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=\r\n]+)$~D',$image,$match)) sendResponse(false,'Use a JPEG, PNG or WebP profile image.',null,400);
            $bytes=base64_decode($match[1],true);
            if($bytes===false)sendResponse(false,'Invalid profile picture.',null,400);
            require_once __DIR__.'/../app/image_optimizer.php';
            try {$clean=optimizeRasterBytes($bytes,256);}
            catch(InvalidArgumentException $e){sendResponse(false,$e->getMessage(),null,400);}
            $image='data:'.$clean['mime'].';base64,'.base64_encode($clean['bytes']);
        }
        $updates[] = "profile_image = ?";
        $params[] = $image;
    }

    // New Preferences
    if (isset($data['email_notif'])) {
        $updates[] = "email_notif = ?";
        $params[] = $data['email_notif'] ? 1 : 0;
    }

    if (isset($data['push_notif'])) {
        $updates[] = "push_notif = ?";
        $params[] = $data['push_notif'] ? 1 : 0;
    }

    if (isset($data['sms_tracking'])) {
        $updates[] = "sms_tracking = ?";
        $params[] = $data['sms_tracking'] ? 1 : 0;
    }

    if (isset($data['theme'])) {
        $updates[] = "theme = ?";
        $params[] = sanitizeInput($data['theme']);
    }

    if (empty($updates)) {
        echo json_encode(['success' => true, 'message' => 'No changes provided.']);
        exit;
    }

    // Bind User ID to END of query execution string
    $params[] = (int)$userId;

    $sql = "UPDATE users SET " . implode(", ", $updates) . " WHERE id = ?";
    $stmt = $pdo->prepare($sql);

    if ($stmt->execute($params)) {
        // Fetch updated user data to return
        $fetchStmt = $pdo->prepare("SELECT id, name, email, phone, address, region, level, level_name, avatar_text, profile_image, status, role, email_notif, push_notif, sms_tracking, theme FROM users WHERE id = ?");
        $fetchStmt->execute([(int)$userId]);
        $user = $fetchStmt->fetch(PDO::FETCH_ASSOC);

        if (!$user) {
            clearSession(); // Wipe the stale cookie
            sendResponse(false, 'User profile not found. Please log in again.', null, 404);
        }

        $userData = [
            'id' => (int)$user['id'],
            'name' => $user['name'],
            'email' => $user['email'],
            'phone' => $user['phone'] ?? '',
            'address' => $user['address'] ?? '',
            'region' => $user['region'] ?? 'Greater Accra',
            'level' => $user['level'] ?? 1,
            'levelName' => $user['level_name'] ?? 'Starter',
            'avatar' => $user['avatar_text'] ?? '',
            'profileImage' => (strlen($user['profile_image'] ?? '') > 50000) ? null : ($user['profile_image'] ?? null),
            'status' => $user['status'],
            'role' => $user['role'],
            'email_notif' => (bool)($user['email_notif'] ?? true),
            'push_notif' => (bool)($user['push_notif'] ?? true),
            'sms_tracking' => (bool)($user['sms_tracking'] ?? true),
            'theme' => $user['theme'] ?? 'blue'
        ];

        sendResponse(true, 'Profile updated successfully', ['user' => $userData]);
    } else {
        sendResponse(false, 'Failed to apply profile updates.', null, 500);
    }
} catch (\Throwable $e) {
    sendResponse(false, 'System error during profile update.', null, 500);
}
