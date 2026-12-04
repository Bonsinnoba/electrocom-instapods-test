<?php
// backend/security.php
// Security Utilities and Middleware
require_once __DIR__ . '/shipping.php';
require_once __DIR__.'/http.php';

// Standardized RBAC Role Groups
if (!defined('RBAC_ADMIN_GROUP')) {
    define('RBAC_ADMIN_GROUP', ['store_manager', 'marketing', 'accountant', 'picker']);
}
if (!defined('RBAC_STAFF_GROUP')) {
    define('RBAC_STAFF_GROUP', ['pos_cashier', 'store_manager', 'picker']);
}
if (!defined('RBAC_SUPER_GROUP')) {
    define('RBAC_SUPER_GROUP', ['super']);
}
if (!defined('RBAC_ALL_ADMINS')) {
    define('RBAC_ALL_ADMINS', array_merge(RBAC_ADMIN_GROUP, RBAC_SUPER_GROUP));
}

/**
 * Hash a password using Argon2id with a server-side pepper.
 */
if (!function_exists('hashPassword')) {
    function hashPassword(string $password)
    {
        $config = $GLOBALS['config'] ?? require_once 'config.php';
        $pepper = $config['PASSWORD_PEPPER'] ?? '';
        return password_hash($password . $pepper, PASSWORD_ARGON2ID);
    }
}

/**
 * Verify a password against a hash.
 */
if (!function_exists('verifyPassword')) {
    function verifyPassword(string $password, string $hash, &$needsRehash = false)
    {
        $config = $GLOBALS['config'] ?? require_once 'config.php';
        $pepper = $config['PASSWORD_PEPPER'] ?? '';
        if (password_verify($password . $pepper, $hash)) {
            $needsRehash = false;
            return true;
        }
        if (password_verify($password, $hash)) {
            $needsRehash = true;
            return true;
        }
        return false;
    }
}

/**
 * Sanitize input to prevent XSS
 */
if (!function_exists('sanitizeXSS')) {
    function sanitizeXSS(mixed $data)
    {
        if ($data === null) return null;
        if (is_array($data)) {
            return array_map('sanitizeXSS', $data);
        }
        return htmlspecialchars(trim((string)$data), ENT_QUOTES, 'UTF-8');
    }
}

/**
 * Legacy alias for sanitizeXSS for backward compatibility
 */
if (!function_exists('sanitizeInput')) {
    function sanitizeInput(mixed $data)
    {
        return sanitizeXSS($data);
    }
}

/**
 * Validate integer input with range check
 */
if (!function_exists('validateInt')) {
    function validateInt(mixed $value, int $min = PHP_INT_MIN, int $max = PHP_INT_MAX): ?int
    {
        if ($value === null || $value === '') return null;
        $intVal = filter_var($value, FILTER_VALIDATE_INT);
        if ($intVal === false) return null;
        if ($intVal < $min || $intVal > $max) return null;
        return $intVal;
    }
}

/**
 * Validate float input with range check
 */
if (!function_exists('validateFloat')) {
    function validateFloat(mixed $value, float $min = -INF, float $max = INF): ?float
    {
        if ($value === null || $value === '') return null;
        $floatVal = filter_var($value, FILTER_VALIDATE_FLOAT);
        if ($floatVal === false) return null;
        if ($floatVal < $min || $floatVal > $max) return null;
        return $floatVal;
    }
}

/**
 * Validate email format
 */
if (!function_exists('validateEmail')) {
    function validateEmail(mixed $value): ?string
    {
        if ($value === null || $value === '') return null;
        $email = filter_var($value, FILTER_VALIDATE_EMAIL);
        if ($email === false) return null;
        return $email;
    }
}

/**
 * Validate string with length limits
 */
if (!function_exists('validateString')) {
    function validateString(mixed $value, int $minLength = 0, int $maxLength = 255): ?string
    {
        if ($value === null || $value === '') return null;
        $str = trim((string)$value);
        $len = mb_strlen($str, 'UTF-8');
        if ($len < $minLength || $len > $maxLength) return null;
        return $str;
    }
}

/**
 * Validate enum value against allowed values
 */
if (!function_exists('validateEnum')) {
    function validateEnum(mixed $value, array $allowedValues): ?string
    {
        if ($value === null || $value === '') return null;
        $str = (string)$value;
        if (!in_array($str, $allowedValues, true)) return null;
        return $str;
    }
}

/**
 * Validate URL format
 */
if (!function_exists('validateUrl')) {
    function validateUrl(mixed $value): ?string
    {
        if ($value === null || $value === '') return null;
        $url = filter_var($value, FILTER_VALIDATE_URL);
        if ($url === false) return null;
        return $url;
    }
}

/**
 * Validate and sanitize file upload
 */
if (!function_exists('validateFileUpload')) {
    function validateFileUpload(array $file, array $allowedMimeTypes = [], int $maxSize = 5242880): ?array
    {
        if (!isset($file['tmp_name']) || !is_uploaded_file($file['tmp_name'])) {
            return null;
        }

        // Check file size
        $fileSize = filesize($file['tmp_name']);
        if ($fileSize === false || $fileSize > $maxSize) {
            return null;
        }

        // Check MIME type
        if (!empty($allowedMimeTypes)) {
            $finfo = finfo_open(FILEINFO_MIME_TYPE);
            $mimeType = finfo_file($finfo, $file['tmp_name']);
            finfo_close($finfo);

            if (!in_array($mimeType, $allowedMimeTypes, true)) {
                return null;
            }
        }

        // Check for common file upload attacks
        $fileName = basename($file['name']);
        if (preg_match('/\.(php|phtml|php3|php4|php5|php7|phps|js|jsp|asp|aspx|exe|sh|bat|cmd|cgi|pl)$/i', $fileName)) {
            return null;
        }

        return [
            'tmp_name' => $file['tmp_name'],
            'name' => $fileName,
            'size' => $fileSize,
            'type' => $mimeType ?? $file['type'] ?? 'application/octet-stream'
        ];
    }
}

/**
 * Validate Email Format
 */
if (!function_exists('isValidEmail')) {
    function isValidEmail(string $email)
    {
        return filter_var($email, FILTER_VALIDATE_EMAIL);
    }
}

/**
 * AES-256-CBC Encryption
 */
if (!function_exists('encryptData')) {
    function encryptData(string $plaintext)
    {
        $config = $GLOBALS['config'] ?? require_once 'config.php';
        $key = $config['DATA_ENCRYPTION_KEY'] ?? '';
        if (!$key) return $plaintext;
        $iv = openssl_random_pseudo_bytes(16);
        $ciphertext = openssl_encrypt($plaintext, 'AES-256-CBC', substr(hash('sha256', $key, true), 0, 32), OPENSSL_RAW_DATA, $iv);
        return base64_encode($iv . $ciphertext);
    }
}

/**
 * Helper to get user IP with proxy support
 */
if (!function_exists('getClientIP')) {
    function getClientIP()
    {
        if (getenv('TRUST_PROXY_HEADERS') === 'true' && !empty($_SERVER['HTTP_X_FORWARDED_FOR'])) {
            $forwarded=trim(explode(',', $_SERVER['HTTP_X_FORWARDED_FOR'])[0]);
            if(filter_var($forwarded,FILTER_VALIDATE_IP))return $forwarded;
        }
        return $_SERVER['REMOTE_ADDR'] ?? 'unknown';
    }
}

if (!function_exists('decryptData')) {
    function decryptData(string $ciphertext)
    {
        $config = $GLOBALS['config'] ?? require_once 'config.php';
        $key = $config['DATA_ENCRYPTION_KEY'] ?? '';
        if (!$key) return $ciphertext;
        $data = base64_decode($ciphertext);
        if ($data === false || strlen($data) < 16) return '';
        $iv = substr($data, 0, 16);
        $raw = substr($data, 16);
        $plaintext = openssl_decrypt($raw, 'AES-256-CBC', substr(hash('sha256', $key, true), 0, 32), OPENSSL_RAW_DATA, $iv);
        return $plaintext === false ? '' : $plaintext;
    }
}

/**
 * Generate JWT Token
 * Minimal payload: only user_id and role to reduce token size
 * Role-based expiration: admin=4h, storefront=2h
 */
if (!function_exists('generateToken')) {
    function generateToken(int $userId, string $role = 'customer')
    {
        $config = $GLOBALS['config'] ?? require_once 'config.php';
        $secret = $config['JWT_SECRET'];
        $header = json_encode(['typ' => 'JWT', 'alg' => 'HS256']);
        
        // Role-based expiration: admin/staff get 4h, customers get 2h
        $isAdmin = in_array($role, ['admin', 'staff']);
        $expirationHours = $isAdmin ? 4 : 2;
        
        $payload = json_encode([
            'user_id' => $userId,
            'auth_version' => currentAuthVersion($userId),
            'role' => $role,
            'exp' => time() + (60 * 60 * $expirationHours),
            'iat' => time()
        ]);
        $b64Header = str_replace(['+', '/', '='], ['-', '_', ''], base64_encode($header));
        $b64Payload = str_replace(['+', '/', '='], ['-', '_', ''], base64_encode($payload));
        $sig = hash_hmac('sha256', "$b64Header.$b64Payload", $secret, true);
        $b64Sig = str_replace(['+', '/', '='], ['-', '_', ''], base64_encode($sig));
        return "$b64Header.$b64Payload.$b64Sig";
    }
}

/**
 * Polyfill for getallheaders() if missing (common in php -S or FastCGI)
 */
if (!function_exists('getallheaders')) {
    function getallheaders() {
        $headers = [];
        foreach ($_SERVER as $name => $value) {
            if (substr($name, 0, 5) == 'HTTP_') {
                $headers[str_replace(' ', '-', ucwords(strtolower(str_replace('_', ' ', substr($name, 5)))))] = $value;
            }
        }
        return $headers;
    }
}

/** HTTP header names are case-insensitive, including through reverse proxies. */
if (!function_exists('requestAppId')) {
    function requestAppId(?string $default = 'storefront'): ?string
    {
        if (isset($_SERVER['HTTP_X_APP_ID'])) return (string) $_SERVER['HTTP_X_APP_ID'];
        foreach (getallheaders() as $name => $value) {
            if (strcasecmp($name, 'X-App-ID') === 0) return (string) $value;
        }
        return $default;
    }
}

/** __Host- prevents sibling subdomains from planting a refresh cookie. */
if(!function_exists('refreshCookieName')) {
    function refreshCookieName(string $app): string {
        $name=$app==='admin'?'ehub_admin_refresh_token':'ehub_store_refresh_token';
        return ($GLOBALS['config']['APP_ENV']??'production')==='production' && !empty($GLOBALS['config']['ADMIN_APP_URL']) ? '__Host-'.$name : $name;
    }
}

/**
 * Generate Device Fingerprint from Request Headers
 * Used for admin panel security only (not storefront)
 */
if (!function_exists('generateDeviceFingerprint')) {
    function generateDeviceFingerprint()
    {
        $headers = function_exists('getallheaders') ? getallheaders() : [];
        
        // Collect stable device characteristics
        $fingerprintData = [
            'user-agent' => $headers['User-Agent'] ?? $_SERVER['HTTP_USER_AGENT'] ?? '',
            'accept-language' => $headers['Accept-Language'] ?? $_SERVER['HTTP_ACCEPT_LANGUAGE'] ?? '',
            'accept-encoding' => $headers['Accept-Encoding'] ?? $_SERVER['HTTP_ACCEPT_ENCODING'] ?? '',
            'sec-ch-ua' => $headers['Sec-Ch-Ua'] ?? '',
            'sec-ch-ua-platform' => $headers['Sec-Ch-Ua-Platform'] ?? '',
            'sec-ch-ua-mobile' => $headers['Sec-Ch-Ua-Mobile'] ?? '',
        ];
        
        // Hash the fingerprint data
        return hash('sha256', json_encode($fingerprintData));
    }
}

/**
 * Log Suspicious Activity
 * Records security events for monitoring and analysis
 */
if (!function_exists('logSuspiciousActivity')) {
    function logSuspiciousActivity(?PDO $pdo, ?int $userId, string $activityType, string $description, string $severity = 'medium')
    {
        if (!$pdo) return;
        
        try {
            $ipAddress = getClientIP();
            $stmt = $pdo->prepare("INSERT INTO suspicious_activity (user_id, ip_address, activity_type, description, severity) VALUES (?, ?, ?, ?, ?)");
            $stmt->execute([$userId, $ipAddress, $activityType, $description, $severity]);
            
            if (function_exists('logApp')) {
                logApp('warn', 'SUSPICIOUS', "$activityType: $description | User: $userId | IP: $ipAddress | Severity: $severity");
            }
        } catch (Exception $e) {
            error_log("Failed to log suspicious activity: " . $e->getMessage());
        }
    }
}

/**
 * Check for Suspicious Activity
 * Returns true if activity threshold is exceeded
 */
if (!function_exists('checkSuspiciousActivity')) {
    function checkSuspiciousActivity(?PDO $pdo, string $ipAddress, ?int $userId = null, int $threshold = 5, int $timeWindowMinutes = 15)
    {
        if (!$pdo) return false;
        
        try {
            $stmt = $pdo->prepare("
                SELECT COUNT(*) as count 
                FROM suspicious_activity 
                WHERE ip_address = ? 
                AND created_at > DATE_SUB(NOW(), INTERVAL ? MINUTE)
                " . ($userId ? "AND user_id = ?" : "")
            );
            
            if ($userId) {
                $stmt->execute([$ipAddress, $timeWindowMinutes, $userId]);
            } else {
                $stmt->execute([$ipAddress, $timeWindowMinutes]);
            }
            
            $result = $stmt->fetch();
            return ($result['count'] ?? 0) >= $threshold;
        } catch (Exception $e) {
            error_log("Failed to check suspicious activity: " . $e->getMessage());
            return false;
        }
    }
}

/**
 * Verify Re-authentication for Critical Actions
 * Requires password confirmation for sensitive operations
 */
if (!function_exists('verifyReauthentication')) {
    function verifyReauthentication(?PDO $pdo, int $userId, string $password, bool $dieOnError = true)
    {
        if (!$pdo) {
            if ($dieOnError) {
                header('Content-Type: application/json');
                http_response_code(500);
                echo json_encode(['success' => false, 'message' => 'Database connection required for re-authentication.']);
                exit;
            }
            return false;
        }
        
        try {
            $stmt = $pdo->prepare("SELECT password_hash FROM users WHERE id = ?");
            $stmt->execute([$userId]);
            $user = $stmt->fetch();
            
            if (!$user) {
                if ($dieOnError) {
                    header('Content-Type: application/json');
                    http_response_code(404);
                    echo json_encode(['success' => false, 'message' => 'User not found.']);
                    exit;
                }
                return false;
            }
            
            $isValid = verifyPassword($password, $user['password_hash']);
            
            if (!$isValid) {
                logSuspiciousActivity($pdo, $userId, 'reauth_failed', 'Failed re-authentication for critical action', 'medium');
                if ($dieOnError) {
                    header('Content-Type: application/json');
                    http_response_code(401);
                    echo json_encode(['success' => false, 'message' => 'Invalid password. Please confirm your identity.']);
                    exit;
                }
                return false;
            }
            
            return true;
        } catch (Exception $e) {
            error_log("Re-authentication verification error: " . $e->getMessage());
            if ($dieOnError) {
                header('Content-Type: application/json');
                http_response_code(500);
                echo json_encode(['success' => false, 'message' => 'Authentication verification failed.']);
                exit;
            }
            return false;
        }
    }
}

/**
 * Authenticate Request
 */
if (!function_exists('authenticate')) {
    function authenticate(?PDO $pdo = null, bool $dieOnError = true)
    {
        unset($GLOBALS['authenticated_user_id'],$GLOBALS['authenticated_app'],$GLOBALS['authenticated_account_role'],$GLOBALS['storefront_session']);
        $pdo = $pdo ?? ($GLOBALS['pdo'] ?? null);
        $token = null;
        $headers = function_exists('getallheaders') ? getallheaders() : [];

        // 0. Identify the calling application for cookie selection
        $appId = requestAppId(null);

        // 1. Explicit Headers (Highest priority to prevent cross-app local HTTP cookie contamination)
        $authHeader = $headers['Authorization'] ?? $headers['authorization'] ?? null;
        if ($authHeader && preg_match('/Bearer\s(\S+)/', $authHeader, $matches)) {
            $token = $matches[1];
        }

        if (!$token) {
            $token = $headers['X-Session-Token'] ?? $headers['x-session-token'] ?? null;
        }

        // 2. Isolated Cookie Check
        if (!$token) {
            if ($appId === 'admin') {
                $token = $_COOKIE['ehub_admin_session'] ?? null;
            } elseif ($appId === 'storefront') {
                $token = $_COOKIE['ehub_store_session'] ?? null;
            }
            
            // Fallback for transition or missing headers
            if (!$token) {
                $token = $_COOKIE['ehub_session'] ?? null;
            }
        }

        if (!$token) {
            if (function_exists('logApp')) logApp('error', 'AUTH', "AUTH FAIL: No token found.");
            if ($dieOnError) {
                header('Content-Type: application/json');
                http_response_code(401);
                echo json_encode(['success' => false, 'message' => 'Unauthorized: Missing or invalid token.']);
                exit;
            }
            return null;
        }

        $parts = is_string($token) && strlen($token) <= 8192 ? explode('.', $token) : [];
        if (count($parts) !== 3) {
            if (function_exists('logApp')) logApp('error', 'AUTH', "AUTH FAIL: Invalid token format. Token parts count: " . count($parts));
            if ($dieOnError) {
                header('Content-Type: application/json');
                http_response_code(401);
                echo json_encode(['success' => false, 'message' => 'Unauthorized: Invalid token format.']);
                exit;
            }
            return null;
        }

        // SECURITY FIX: Verify Signature
        $config = $GLOBALS['config'] ?? require_once 'config.php';
        $secret = $config['JWT_SECRET'];
        $headerAndPayload = $parts[0] . '.' . $parts[1];
        
        // Re-calculate signature
        $expectedSig = hash_hmac('sha256', $headerAndPayload, $secret, true);
        $encodedSig = str_replace(['+', '/', '='], ['-', '_', ''], base64_encode($expectedSig));

        if (!hash_equals($encodedSig, $parts[2])) {
            if (function_exists('logApp')) logApp('error', 'AUTH', "AUTH FAIL: Invalid token signature.");
            if ($dieOnError) {
                header('Content-Type: application/json');
                http_response_code(401);
                echo json_encode(['success' => false, 'message' => 'Unauthorized: Invalid token signature.']);
                exit;
            }
            return null;
        }

        // Check if token has been revoked (blacklist check)
        if ($pdo) {
            try {
                $tokenSignature = $parts[2];
                $revokeCheck = $pdo->prepare("SELECT id FROM revoked_tokens WHERE token_signature = ? AND expires_at > NOW() LIMIT 1");
                $revokeCheck->execute([$tokenSignature]);
                if ($revokeCheck->fetch()) {
                    if (function_exists('logApp')) logApp('error', 'AUTH', "AUTH FAIL: Token has been revoked (blacklisted).");
                    if ($dieOnError) {
                        header('Content-Type: application/json');
                        http_response_code(401);
                        echo json_encode(['success' => false, 'message' => 'Unauthorized: Token has been revoked. Please log in again.']);
                        exit;
                    }
                    return null;
                }
            } catch (Exception $e) {
                // Revocation storage is a security boundary; fail closed if unavailable.
                error_log("Token blacklist check unavailable");
                if ($dieOnError) { http_response_code(503); header("Content-Type: application/json"); echo json_encode(["success"=>false,"message"=>"Authentication temporarily unavailable."]); exit; }
                return null;
            }
        }

        $payload = json_decode(base64_decode(str_replace(['-', '_'], ['+', '/'], $parts[1])), true);

        $jwtHeader = json_decode(base64_decode(strtr($parts[0], '-_', '+/'), true) ?: '', true);
        if (!is_array($jwtHeader) || ($jwtHeader['alg'] ?? '') !== 'HS256' || ($jwtHeader['typ'] ?? '') !== 'JWT' || !is_array($payload) || !is_int($payload['exp'] ?? null) || $payload['exp'] <= time() || !is_int($payload['user_id'] ?? null) || $payload['user_id'] < 1) {
            if (function_exists('logApp')) logApp('error', 'AUTH', "AUTH FAIL: Token expired.");
            clearSession();
            if ($dieOnError) {
                header('Content-Type: application/json');
                http_response_code(401);
                echo json_encode(['success' => false, 'message' => 'Unauthorized: Token expired.']);
                exit;
            }
            return null;
        }

        $userId = $payload['user_id'] ?? null;
        $role = $payload['role'] ?? 'customer';

        // If PDO is available, verify the user actually exists and is not suspended
        if ($userId && $pdo) {
            $stmt = $pdo->prepare("SELECT id, status, role, auth_version FROM users WHERE id = ?");
            $stmt->execute([$userId]);
            $user = $stmt->fetch();

            if (!$user) {
                if (function_exists('logApp')) logApp('error', 'AUTH', "AUTH FAIL: User ID $userId no longer exists.");
                clearSession();
                if ($dieOnError) {
                    header('Content-Type: application/json');
                    http_response_code(401);
                    echo json_encode(['success' => false, 'message' => 'Account no longer exists. Please log in again.']);
                    exit;
                }
                return null;
            }

            if ((int)($payload['auth_version'] ?? 0) !== (int)$user['auth_version']) {
                if($dieOnError){http_response_code(401);header('Content-Type: application/json');echo json_encode(['success'=>false,'message'=>'Your sign-in has expired. Sign in again.']);exit;}return null;
            }
            if (($user['status'] ?? '') !== 'Active') {
                if (function_exists('logApp')) logApp('warn', 'AUTH', "AUTH BLOCKED: User ID $userId is suspended.");
                clearSession();
                if ($dieOnError) {
                    header('Content-Type: application/json');
                    http_response_code(403);
                    echo json_encode(['success' => false, 'message' => 'Your account is not active. Please contact support.']);
                    exit;
                }
                return null;
            }
        }

        if (isset($payload['session_app']) && !in_array($payload['session_app'],['storefront','admin'],true)) { if($dieOnError)sendResponse(false,'Invalid session context.',null,401);return null; }
        if ($userId && $pdo && isset($user) && (($user['role'] !== 'customer' && ($payload['session_app']??null)!=='storefront') || !empty($payload['admin_sid']))) {
            require_once __DIR__.'/staff_access.php';
            if(!staffAccessEnforce($pdo,(int)$userId,$user['role'],$dieOnError))return null;
            require_once __DIR__ . '/admin_pin_sessions.php';
            if (adminInterfaceRole($user['role']) || !empty($payload['admin_sid'])) {
                $pinEndpoint = realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === realpath(dirname(__DIR__) . '/api/admin_pin.php');
                $session = readAdminPinSession($pdo,(int)$userId,$payload['admin_sid'] ?? null,$pinEndpoint);
                $GLOBALS['admin_pin_session'] = $session;
            }
        }
        $GLOBALS['authenticated_user_id']=(int)$userId;
        $GLOBALS['authenticated_app']=$payload['session_app']??(!empty($payload['admin_sid'])?'admin':'storefront');
        if ($pdo && $GLOBALS['authenticated_app']==='storefront') {
            require_once __DIR__.'/storefront_sessions.php';
            $store=readStorefrontSession($pdo,(int)$userId,$payload['store_sid']??null,$dieOnError);
            if(!$store)return null;
            $GLOBALS['storefront_session']=$store;
        }
        if(!interfaceRequestAllowed($GLOBALS['authenticated_app'],$dieOnError))return null;
        $GLOBALS['authenticated_account_role']=$user['role']??$role;
        if($GLOBALS['authenticated_app']==='storefront' && preg_match('/^(admin_|super_|pos_)/',basename($_SERVER['SCRIPT_FILENAME']??''))){if($dieOnError)sendResponse(false,'Use a staff-interface session for this action.',null,403);return null;}
        return $userId;
    }
}

/**
 * Clear the session cookie
 */
if (!function_exists('clearSession')) {
    function clearSession() {
        $headers = function_exists("getallheaders") ? getallheaders() : [];
        $appId = requestAppId();
        $isProd = ($GLOBALS['config']['APP_ENV'] ?? 'production') === 'production';
        $cookieParams = [
            'expires' => time() - 3600,
            'path' => '/',
            'domain' => '',
            'secure' => $isProd ? true : (isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] === 'on'),
            'httponly' => true,
            'samesite' => $isProd ? 'Strict' : 'Lax'
        ];
        
        // Clear all possible session cookies to ensure clean isolation
        setcookie('ehub_session', '', $cookieParams);
        setcookie($appId === 'admin' ? 'ehub_admin_session' : 'ehub_store_session', '', $cookieParams);
        setcookie('ehub_refresh_token', '', $cookieParams);
    }
}

/**
 * Get User Role
 */
if (!function_exists('getUserRole')) {
    function getUserRole(int $userId, PDO $pdo)
    {
        $stmt = $pdo->prepare("SELECT role, status FROM users WHERE id = ?");
        $stmt->execute([$userId]);
        $row = $stmt->fetch();
        if (!$row) return null;
        if (in_array($row['status'], ['Suspended','Deleted','Purged'], true)) {
            header('Content-Type: application/json');
            http_response_code(403);
            echo json_encode(['success' => false, 'message' => 'Your account is not active.']);
            exit;
        }
        if(($GLOBALS['authenticated_user_id']??null)===$userId && ($GLOBALS['authenticated_app']??null)==='storefront')return 'customer';
        return $row['role'];
    }
}


/**
 * Get User Name
 */
if (!function_exists('getUserName')) {
    function getUserName(int $userId, PDO $pdo)
    {
        $stmt = $pdo->prepare("SELECT name FROM users WHERE id = ?");
        $stmt->execute([$userId]);
        $row = $stmt->fetch();
        return $row ? $row['name'] : 'System';
    }
}

/**
 * Admin audit trail logger for critical mutations.
 */
if (!function_exists('logAdminAudit')) {
    function logAdminAudit(PDO $pdo, int $actorUserId, string $action, string $entityType, $entityId = null, $changes = null)
    {
        try {
            $pdo->exec("CREATE TABLE IF NOT EXISTS admin_audit_logs (
                id BIGINT AUTO_INCREMENT PRIMARY KEY,
                actor_user_id INT NOT NULL,
                actor_role VARCHAR(50) DEFAULT NULL,
                action VARCHAR(120) NOT NULL,
                entity_type VARCHAR(80) NOT NULL,
                entity_id VARCHAR(120) DEFAULT NULL,
                changes_json JSON DEFAULT NULL,
                ip_address VARCHAR(45) DEFAULT NULL,
                user_agent VARCHAR(255) DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_actor_created (actor_user_id, created_at),
                INDEX idx_entity (entity_type, entity_id)
            )");

            $role = getUserRole($actorUserId, $pdo);
            $ip = getClientIP();
            $ua = substr($_SERVER['HTTP_USER_AGENT'] ?? '', 0, 255);
            $changesJson = $changes !== null ? json_encode($changes) : null;

            $stmt = $pdo->prepare("INSERT INTO admin_audit_logs (actor_user_id, actor_role, action, entity_type, entity_id, changes_json, ip_address, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
            $stmt->execute([
                (int)$actorUserId,
                $role,
                (string)$action,
                (string)$entityType,
                $entityId !== null ? (string)$entityId : null,
                $changesJson,
                $ip,
                $ua
            ]);
        } catch (Throwable $e) {
            if (function_exists('logger')) {
                logger('error', 'AUDIT', 'Failed to write audit log: ' . $e->getMessage());
            }
        }
    }
}


/**
 * Check if Super Admin (non-blocking)
 */
if (!function_exists('isSuperAdmin')) {
    function isSuperAdmin(PDO $pdo)
    {
        $userId = authenticate($pdo, false);
        return $userId !== null && getUserRole($userId, $pdo) === 'super';
    }
}

/**
 * Get User Details including Branch
 */
if (!function_exists('getUserDetails')) {
    function getUserDetails(int $userId, PDO $pdo)
    {
        $stmt = $pdo->prepare("SELECT id, name as username, role FROM users WHERE id = ?");
        $stmt->execute([$userId]);
        return $stmt->fetch(PDO::FETCH_ASSOC);
    }
}


/**
 * Require Role
 */
if (!function_exists('requireRole')) {
    function requireRole(string|array $roles, PDO $pdo)
    {
        $userId = authenticate($pdo);
        $role = getUserRole($userId, $pdo);
        if (!is_array($roles)) $roles = [$roles];
        if ($role === 'super' || in_array($role, $roles)) return $userId;
        header('Content-Type: application/json');
        http_response_code(403);
        echo json_encode(['success' => false, 'message' => 'Forbidden.']);
        exit;
    }
}

/**
 * Logger
 */
if (!function_exists('logger')) {
    function logger(string $level, string $source, string $message)
    {
        static $isLogging = false;
        if ($isLogging) return; 
        $isLogging = true;

        $level = strtolower($level);
        if ($level === 'info' && function_exists('isDebugEnabled') && !isDebugEnabled()) {
            $isLogging = false;
            return;
        }

        // 1. Context Extraction
        $userIdCtx = null;
        $token = null;
        $headers = function_exists('getallheaders') ? getallheaders() : [];
        $authHeader = $headers['Authorization'] ?? $headers['authorization'] ?? null;
        if ($authHeader && preg_match('/Bearer\s(\S+)/', $authHeader, $matches)) {
            $token = $matches[1];
        } elseif (isset($_COOKIE['ehub_session'])) {
            $token = $_COOKIE['ehub_session'];
        }

        if ($token) {
            $parts = is_string($token) && strlen($token) <= 8192 ? explode('.', $token) : [];
            if (count($parts) === 3) {
                $payload = json_decode(base64_decode(str_replace(['-', '_'], ['+', '/'], $parts[1])), true);
                if (isset($payload['user_id'])) {
                    $userIdCtx = (int)$payload['user_id'];
                }
            }
        }

        $method = $_SERVER['REQUEST_METHOD'] ?? 'CLI';
        $uri    = $_SERVER['REQUEST_URI'] ?? 'n/a';
        $ip     = function_exists('getClientIP') ? getClientIP() : ($_SERVER['REMOTE_ADDR'] ?? null);
        $methodUri = "$method $uri";

        // 2. Write to the database — this is the durable, cross-instance store.
        // (Local log FILES don't survive across container restarts/multiple
        // instances on most modern PHP hosting, which is why the System Logs
        // page could appear permanently empty even though logger() was being
        // called constantly throughout the app.)
        $wroteToDb = false;
        global $pdo;
        if (isset($pdo) && $pdo instanceof PDO) {
            try {
                // Check via information_schema (a plain SELECT) before ever
                // running CREATE TABLE. This isn't just a performance nicety:
                // DDL statements always cause MySQL/InnoDB to implicitly
                // commit whatever transaction the CALLER currently has open,
                // even when the table already exists and the statement is a
                // total no-op. Since logger() is called from dozens of
                // places throughout the app - many of them inside their own
                // beginTransaction()/commit() blocks - an unconditional
                // CREATE TABLE here silently commits those transactions
                // early. The caller's own final commit() then fails with
                // "There is no active transaction", even though the real
                // writes already landed. Confirmed via live end-to-end
                // testing against admin_orders.php's picker_update action.
                static $systemLogsTableChecked = false;
                if (!$systemLogsTableChecked) {
                    $systemLogsTableChecked = true;
                    $tableExists = (bool)$pdo->query("
                        SELECT COUNT(*) FROM information_schema.TABLES
                        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'system_logs'
                    ")->fetchColumn();
                    if (!$tableExists && !$pdo->inTransaction()) {
                        $pdo->exec("CREATE TABLE IF NOT EXISTS system_logs (
                            id BIGINT AUTO_INCREMENT PRIMARY KEY,
                            level VARCHAR(20) NOT NULL,
                            source VARCHAR(100) NOT NULL,
                            method_uri VARCHAR(500) DEFAULT NULL,
                            ip VARCHAR(45) DEFAULT NULL,
                            user_id INT DEFAULT NULL,
                            message TEXT,
                            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                            INDEX idx_created_at (created_at),
                            INDEX idx_level (level)
                        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
                    }
                }

                $stmt = $pdo->prepare("
                    INSERT INTO system_logs (level, source, method_uri, ip, user_id, message)
                    VALUES (?, ?, ?, ?, ?, ?)
                ");
                $stmt->execute([strtoupper($level), strtoupper($source), $methodUri, $ip, $userIdCtx, $message]);
                $wroteToDb = true;
            } catch (Throwable $e) {
                // Fall through to file-based logging below
                $wroteToDb = false;
            }
        }

        // 3. Best-effort file fallback (kept only for local/dev environments
        // where the DB write couldn't happen for some reason).
        if (!$wroteToDb) {
            $logDir = __DIR__ . '/logs';
            if (!is_dir($logDir)) @mkdir($logDir, 0755, true);
            $ts = date('Y-m-d H:i:s');
            $lvl = strtoupper($level);
            $src = strtoupper($source);
            $uidPart = $userIdCtx !== null ? " [UID:{$userIdCtx}]" : '';
            $line = "$ts [$lvl] [$src] [$methodUri] [$ip]$uidPart $message" . PHP_EOL;
            $dailyFile = $logDir . '/app-' . date('Y-m-d') . '.log';
            @file_put_contents($dailyFile, $line, FILE_APPEND | LOCK_EX);
        }

        $isLogging = false;
    }
}

/**
 * Rate Limiter
 * $limit: request count per window
 * $window: time window in seconds (e.g., 60 for minute, 3600 for hour)
 */
if (!function_exists('checkRateLimit')) {
    function checkRateLimit(PDO $pdo, int $limit = 300, int $window = 60, string $action = 'default')
    {
        // Fixed windows are counted atomically. Request paths never run schema DDL.
        $bucket=(int)(floor(time()/max(1,$window))*max(1,$window));
        $key=hash('sha256',getClientIP().'|'.$action.'|'.$window.'|'.$bucket);
        try {
            $q=$pdo->prepare('INSERT INTO security_request_limits (bucket_key,requests,expires_at) VALUES (?,1,?) ON DUPLICATE KEY UPDATE requests=requests+1');
            $q->execute([$key,gmdate('Y-m-d H:i:s',$bucket+$window)]);
            $q=$pdo->prepare('SELECT requests FROM security_request_limits WHERE bucket_key=?');$q->execute([$key]);
            if((int)$q->fetchColumn()>$limit) {
                header('Retry-After: '.max(1,$bucket+$window-time()));http_response_code(429);
                header('Content-Type: application/json');echo json_encode(['success'=>false,'message'=>'Too many attempts. Please retry later.']);exit;
            }
        } catch(Throwable $e) {
            error_log('Rate-limit storage unavailable');http_response_code(503);header('Content-Type: application/json');echo json_encode(['success'=>false,'message'=>'Security checks temporarily unavailable.']);exit;
        }
    }
}

/**
 * Maintenance Mode Check
 */
if (!function_exists('checkMaintenanceMode')) {
    function checkMaintenanceMode(PDO $pdo)
    {
        $settingsFile = dirname(__DIR__) . '/api/data/super_settings.json';
        if (file_exists($settingsFile)) {
            $settings = json_decode(file_get_contents($settingsFile), true);
            if (isset($settings['maintenanceMode']) && $settings['maintenanceMode'] === true) {
                if (isSuperAdmin($pdo)) return;
                $script = basename($_SERVER['SCRIPT_NAME']);
                if (in_array($script, ['super_settings.php', 'login.php', 'get_site_settings.php', 'get_homepage_boot.php'])) return;
                header('Content-Type: application/json');
                http_response_code(503);
                echo json_encode(['success' => false, 'maintenance' => true, 'message' => 'Under maintenance.']);
                exit;
            }
        }
    }
}

/**
 * Generate CSRF Token
 */
if (!function_exists('generateCSRFToken')) {
    function generateCSRFToken(): string
    {
        if (session_status() === PHP_SESSION_NONE) {
            session_start([
                'use_strict_mode'=>1, 'use_only_cookies'=>1,
                'cookie_httponly'=>true, 'cookie_samesite'=>'Strict',
                'cookie_secure'=>($GLOBALS['config']['APP_ENV']??'production')==='production',
            ]);
        }
        
        $token = bin2hex(random_bytes(32));
        $_SESSION['csrf_token'] = $token;
        $_SESSION['csrf_token_time'] = time();
        
        return $token;
    }
}

/**
 * Validate CSRF Token
 */
if (!function_exists('validateCSRFToken')) {
    function validateCSRFToken(?string $token = null): bool
    {
        // Bypass CSRF validation if request has a valid Authorization Bearer token (API/stateless mode)
        $headers = function_exists('getallheaders') ? getallheaders() : [];
        $authHeader = $headers['Authorization'] ?? $headers['authorization'] ?? null;
        if ($authHeader && preg_match('/Bearer\s(\S+)/', $authHeader)) {
            return true;
        }

        if (session_status() === PHP_SESSION_NONE) {
            session_start([
                'use_strict_mode'=>1, 'use_only_cookies'=>1,
                'cookie_httponly'=>true, 'cookie_samesite'=>'Strict',
                'cookie_secure'=>($GLOBALS['config']['APP_ENV']??'production')==='production',
            ]);
        }
        
        $sessionToken = $_SESSION['csrf_token'] ?? null;
        $tokenTime = $_SESSION['csrf_token_time'] ?? 0;
        
        // Token expires after 1 hour
        if (time() - $tokenTime > 3600) {
            unset($_SESSION['csrf_token']);
            unset($_SESSION['csrf_token_time']);
            return false;
        }
        
        if (!$token || !$sessionToken) {
            return false;
        }
        
        return hash_equals($sessionToken, $token);
    }
}

/**
 * Get CSRF Token from Request
 */
if (!function_exists('getCSRFTokenFromRequest')) {
    function getCSRFTokenFromRequest(): ?string
    {
        // Check header first
        $headers = function_exists('getallheaders') ? getallheaders() : [];
        $token = $headers['X-CSRF-Token'] ?? $headers['x-csrf-token'] ?? null;
        
        if ($token) {
            return $token;
        }
        
        // Check POST body
        $data = json_decode(file_get_contents('php://input'), true);
        return $data['csrf_token'] ?? $_POST['csrf_token'] ?? null;
    }
}

/**
 * Debug Mode Status
 * Uses the cached merged settings to avoid a raw DB query on every request.
 */
if (!function_exists('isDebugEnabled')) {
    function isDebugEnabled(): bool
    {
        // A database row or browser setting cannot enable diagnostic output.
        return filter_var(getenv('APP_DEBUG') ?: 'false', FILTER_VALIDATE_BOOLEAN);
    }
}

/**
 * Get Effective Price
 * Calculates the current price based on percentage discounts and expiry
 */
if (!function_exists('getEffectivePrice')) {
    function getEffectivePrice(array $product)
    {
        $basePrice = (float)($product['price'] ?? 0);
        $discountPercent = (int)($product['discount_percent'] ?? 0);
        $saleEndsAt = $product['sale_ends_at'] ?? null;

        if ($discountPercent > 0) {
            $isExpired = false;
            if ($saleEndsAt) {
                $expiryTime = strtotime($saleEndsAt);
                if ($expiryTime < time()) {
                    $isExpired = true;
                }
            }

            if (!$isExpired) {
                $discountAmount = $basePrice * ($discountPercent / 100);
                return max(0, $basePrice - $discountAmount);
            }
        }

        return $basePrice;
    }
}
/**
 * Update User Level based on spend
 */
if (!function_exists('updateUserLevel')) {
    function updateUserLevel(int $userId, PDO $pdo)
    {
        try {
            // 1. Calculate total spend from completed orders
            $stmt = $pdo->prepare("
                SELECT SUM(total_amount) 
                FROM orders 
                WHERE user_id = ? AND status IN ('delivered', 'completed')
            ");
            $stmt->execute([$userId]);
            $totalSpend = (float)$stmt->fetchColumn() ?: 0;

            // 2. Determine Level based on spend
            $config = $GLOBALS['config'] ?? require_once 'config.php';
            $eliteThreshold = $config['ELITE_THRESHOLD'] ?? 500;
            $vipThreshold = $config['VIP_THRESHOLD'] ?? 2000;

            $levelName = "Starter";
            $levelNum = 1;

            if ($totalSpend >= $vipThreshold) {
                $levelName = "VIP"; $levelNum = 3;
            } elseif ($totalSpend >= $eliteThreshold) {
                $levelName = "Elite"; $levelNum = 2;
            }

            // 3. Update user level in DB if it changed
            $stmt = $pdo->prepare("UPDATE users SET level = ?, level_name = ? WHERE id = ? AND (level != ? OR level_name != ? OR level_name IS NULL)");
            $stmt->execute([$levelNum, $levelName, $userId, $levelNum, $levelName]);
            
            return [
                'total_spend' => $totalSpend,
                'level_name' => $levelName,
                'level_num' => $levelNum
            ];
        } catch (Exception $e) {
            error_log("Update user level error: " . $e->getMessage());
            return null;
        }
    }
}
/**
 * Centrally scrub user object for safe API transmission.
 * Strips password hashes, secrets, and other sensitive metadata.
 */
if (!function_exists('scrubUser')) {
    function scrubUser(array $user)
    {
        if (!$user || !is_array($user)) return null;
        
        $sensitiveFields = [
            'password_hash', 
            'two_factor_secret', 
            'temp_otp', 
            'reset_token', 
            'profile_image_raw', // Large binary data
            'auth_provider_id'
        ];

        foreach ($sensitiveFields as $field) {
            unset($user[$field]);
        }

        // Cast numeric types for consistency
        if (isset($user['id'])) $user['id'] = (int)$user['id'];
        if (isset($user['level'])) $user['level'] = (int)$user['level'];
        if (isset($user['loyalty_points'])) $user['loyalty_points'] = (int)$user['loyalty_points'];
        if (isset($user['login_attempts'])) $user['login_attempts'] = (int)$user['login_attempts'];

        return $user;
    }
}

/**
 * Generate Refresh Token
 * Creates a cryptographically secure random refresh token (7 days expiry)
 */
if (!function_exists('generateRefreshToken')) {
    function generateRefreshToken()
    {
        return bin2hex(random_bytes(32));
    }
}

/**
 * Hash Refresh Token
 * Hashes the refresh token before storing in database
 */
if (!function_exists('hashRefreshToken')) {
    function hashRefreshToken(string $token)
    {
        return hash('sha256', $token);
    }
}

/**
 * Store Refresh Token in Database
 * Stores the hashed refresh token with user and device info
 */
if (!function_exists('storeRefreshToken')) {
    function storeRefreshToken(PDO $pdo, int $userId, string $token, ?string $deviceFingerprint = null, ?string $ipAddress = null, ?string $userAgent = null)
    {
        $tokenHash = hashRefreshToken($token);
        $expiresAt = date('Y-m-d H:i:s', time() + (60 * 60 * 24 * 7)); // 7 days
        
        // Revoke old tokens for same device (token rotation)
        if ($deviceFingerprint) {
            $stmt = $pdo->prepare("UPDATE refresh_tokens SET is_revoked = TRUE, revoked_at = NOW() WHERE user_id = ? AND device_fingerprint = ? AND is_revoked = FALSE");
            $stmt->execute([$userId, $deviceFingerprint]);
        }
        
        $stmt = $pdo->prepare("
            INSERT INTO refresh_tokens (user_id, token_hash, device_fingerprint, ip_address, user_agent, expires_at, last_used_at)
            VALUES (?, ?, ?, ?, ?, ?, NOW())
        ");
        return $stmt->execute([$userId, $tokenHash, $deviceFingerprint, $ipAddress, $userAgent, $expiresAt]);
    }
}

/**
 * Verify Refresh Token
 * Verifies the refresh token and returns user_id if valid
 */
if (!function_exists('verifyRefreshToken')) {
    function verifyRefreshToken(PDO $pdo, string $token, ?int $maxIdleSeconds = null)
    {
        $tokenHash = hashRefreshToken($token);
        
        $stmt = $pdo->prepare("
            SELECT rt.id, rt.user_id, rt.expires_at, rt.is_revoked, rt.last_used_at, u.status
            FROM refresh_tokens rt
            JOIN users u ON rt.user_id = u.id
            WHERE rt.token_hash = ? AND rt.is_revoked = FALSE
        ");
        $stmt->execute([$tokenHash]);
        $record = $stmt->fetch(PDO::FETCH_ASSOC);
        
        if (!$record) {
            return null;
        }
        
        // Check if expired (absolute ceiling — 7 days)
        if (strtotime($record['expires_at']) < time()) {
            // Mark as revoked
            $stmt = $pdo->prepare("UPDATE refresh_tokens SET is_revoked = TRUE, revoked_at = NOW() WHERE id = ?");
            $stmt->execute([$record['id']]);
            return null;
        }

        // Check inactivity window — this is the real security boundary, independent
        // of the 7-day absolute expiry. It's enforced here (server-side) so a
        // stolen refresh token cookie replayed after hours of dormancy stops
        // working, and so a user can't extend their own session past the policy
        // limit simply by disabling the client-side idle-logout JS.
        if ($maxIdleSeconds !== null && $record['last_used_at']) {
            $idleSeconds = time() - strtotime($record['last_used_at']);
            if ($idleSeconds > $maxIdleSeconds) {
                $stmt = $pdo->prepare("UPDATE refresh_tokens SET is_revoked = TRUE, revoked_at = NOW() WHERE id = ?");
                $stmt->execute([$record['id']]);
                return null;
            }
        }
        
        // Check if user account is active
        if (in_array($record['status'], ['Suspended','Deleted','Purged'], true)) {
            return null;
        }
        
        // Update last_used_at
        $stmt = $pdo->prepare("UPDATE refresh_tokens SET last_used_at = NOW() WHERE id = ?");
        $stmt->execute([$record['id']]);
        
        return (int)$record['user_id'];
    }
}

/**
 * Revoke Refresh Token
 * Revokes a specific refresh token
 */
if (!function_exists('revokeRefreshToken')) {
    function revokeRefreshToken(PDO $pdo, string $token)
    {
        $tokenHash = hashRefreshToken($token);
        $stmt = $pdo->prepare("UPDATE refresh_tokens SET is_revoked = TRUE, revoked_at = NOW() WHERE token_hash = ?");
        return $stmt->execute([$tokenHash]);
    }
}

/**
 * Revoke All User Refresh Tokens
 * Revokes all refresh tokens for a user (e.g., on password change)
 */
if (!function_exists('revokeAllUserRefreshTokens')) {
    function revokeAllUserRefreshTokens(PDO $pdo, int $userId)
    {
        $stmt = $pdo->prepare("UPDATE refresh_tokens SET is_revoked = TRUE, revoked_at = NOW() WHERE user_id = ? AND is_revoked = FALSE");
        return $stmt->execute([$userId]);
    }
}

/**
 * Generate Short-lived Access Token (15 minutes)
 * Used for API requests, stored in memory only
 */
if (!function_exists('generateAccessToken')) {
    function generateAccessToken(int $userId, string $role = 'customer', ?string $adminSid = null, ?string $sessionApp = null, ?string $storeSid = null)
    {
        $config = $GLOBALS['config'] ?? require_once 'config.php';
        $secret = $config['JWT_SECRET'];
        $header = json_encode(['typ' => 'JWT', 'alg' => 'HS256']);
        
        $payload = json_encode([
            'user_id' => $userId,
            'auth_version' => currentAuthVersion($userId),
            'role' => $role,
            'exp' => time() + (60 * 15), // 15 minutes
            'iat' => time(),
            'admin_sid' => $adminSid,
            'session_app' => $sessionApp ?? ($adminSid ? 'admin' : 'storefront'),
            'store_sid' => $storeSid,
            'type' => 'access'
        ]);
        $b64Header = str_replace(['+', '/', '='], ['-', '_', ''], base64_encode($header));
        $b64Payload = str_replace(['+', '/', '='], ['-', '_', ''], base64_encode($payload));
        $sig = hash_hmac('sha256', "$b64Header.$b64Payload", $secret, true);
        $b64Sig = str_replace(['+', '/', '='], ['-', '_', ''], base64_encode($sig));
        return "$b64Header.$b64Payload.$b64Sig";
    }
}

/** Invalidates all previously issued access tokens after sensitive changes. */
if (!function_exists('currentAuthVersion')) {
function currentAuthVersion(int $userId): int {
    $db = $GLOBALS['pdo'] ?? null;
    if (!$db) throw new RuntimeException('Authentication database unavailable');
    $q=$db->prepare('SELECT auth_version FROM users WHERE id=?');$q->execute([$userId]);
    $version=$q->fetchColumn();
    if ($version === false) throw new RuntimeException('Authentication account unavailable');
    return (int)$version;
}
}
