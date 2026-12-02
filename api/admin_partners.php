<?php
// backend/admin_partners.php
require __DIR__ . '/../app/cors_middleware.php';
require __DIR__ . '/../app/db.php';
require __DIR__ . '/../app/security.php';
require_once __DIR__ . '/../app/cache.php';
require_once __DIR__ . '/../app/storage.php';

header('Content-Type: application/json');
header('Cache-Control: no-cache, no-store, must-revalidate');
header('Pragma: no-cache');
header('Expires: 0');

// Authenticate and Require Roles
try {
    $userId = requireRole(['store_manager', 'marketing'], $pdo);
    $userName = getUserName($userId, $pdo);
} catch (Exception $e) {
    http_response_code(401);
    echo json_encode(['success' => false, 'message' => $e->getMessage()]);
    exit;
}

// Validate CSRF token for state-changing requests
if ($_SERVER['REQUEST_METHOD'] === 'POST' || $_SERVER['REQUEST_METHOD'] === 'PUT' || $_SERVER['REQUEST_METHOD'] === 'DELETE') {
    $csrfToken = getCSRFTokenFromRequest();
    if (!validateCSRFToken($csrfToken)) {
        http_response_code(403);
        echo json_encode(['success' => false, 'message' => 'Invalid or expired CSRF token.']);
        exit;
    }
}

// Self-healing: Ensure table exists
try {
    $pdo->exec("CREATE TABLE IF NOT EXISTS partners (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        logo_url LONGTEXT NOT NULL,
        display_order INT DEFAULT 0,
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )");
} catch (Exception $e) {
    // Silently continue
}

/**
 * Helper to validate file type using magic numbers
 */
if (!function_exists('validateFileTypeByMagicNumber')) {
    function validateFileTypeByMagicNumber(string $filePath, array $allowedTypes): bool
    {
        if (!file_exists($filePath) || !is_readable($filePath)) {
            return false;
        }

        $handle = fopen($filePath, 'rb');
        if (!$handle) {
            return false;
        }

        $bytes = fread($handle, 12);
        fclose($handle);

        if (strlen($bytes) < 4) {
            return false;
        }

        // Magic number signatures
        $signatures = [
            'image/jpeg' => "\xFF\xD8\xFF",
            'image/png' => "\x89\x50\x4E\x47",
            'image/gif' => "\x47\x49\x46",
            'image/webp' => "\x52\x49\x46\x46"
        ];

        foreach ($allowedTypes as $type) {
            if (isset($signatures[$type]) && strpos($bytes, $signatures[$type]) === 0) {
                return true;
            }
        }

        return false;
    }
}

/**
 * Helper to save base64 image string as a partner logo file
 */
if (!function_exists('saveBase64PartnerLogo')) {
    function saveBase64PartnerLogo(string $base64String): string
    {
        if (!$base64String || strpos($base64String, 'data:image') === false) {
            return normalizeLocalPath($base64String);
        }

        $parts = explode(',', $base64String);
        if (count($parts) < 2) return $base64String;

        $header = $parts[0];
        $data = base64_decode($parts[1]);

        // Validate MIME type from header
        preg_match('/image\/([a-z0-9+-]+)/', $header, $matches);
        $mimeType = $matches[0] ?? '';
        $ext = $matches[1] ?? 'png';
        $ext = ($ext === 'jpeg') ? 'jpg' : $ext;

        // Only allow specific MIME types
        $allowedMimeTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
        if (!in_array($mimeType, $allowedMimeTypes)) {
            return normalizeLocalPath($base64String);
        }

        $filename = 'logo_' . uniqid() . '.' . $ext;
        $tempPath = sys_get_temp_dir() . '/' . $filename;

        if (file_put_contents($tempPath, $data)) {
            // Validate the saved file using magic numbers
            if (!validateFileTypeByMagicNumber($tempPath, $allowedMimeTypes)) {
                @unlink($tempPath);
                return normalizeLocalPath($base64String);
            }
            return getStorage()->save($tempPath, 'partners', $filename);
        }

        return $base64String;
    }
}

$method = $_SERVER['REQUEST_METHOD'];

try {
    if ($method === 'GET') {
        // Fetch All Partners (including inactive)
        $stmt = $pdo->prepare("SELECT * FROM partners ORDER BY display_order ASC, created_at ASC");
        $stmt->execute();
        $partners = $stmt->fetchAll(PDO::FETCH_ASSOC);
        echo json_encode(['success' => true, 'data' => $partners]);
    } elseif ($method === 'POST') {
        $data = json_decode(file_get_contents("php://input"), true);

        $action = $data['action'] ?? 'create';

        if ($action === 'create') {
            $logo_url = saveBase64PartnerLogo($data['logo_url'] ?? '');
            $stmt = $pdo->prepare("INSERT INTO partners (name, logo_url, display_order, is_active) VALUES (?, ?, ?, ?)");
            $stmt->execute([
                sanitizeInput($data['name']),
                $logo_url,
                (int)$data['display_order'],
                isset($data['is_active']) ? (int)$data['is_active'] : 1
            ]);
            $newId = $pdo->lastInsertId();
            logger('info', 'APPEARANCE', "New partner created (ID: {$newId}) by {$userName}");
            eh_cache_delete('homepage_boot_policy_v1', 'homepage');
            echo json_encode(['success' => true, 'id' => $newId]);
        } elseif ($action === 'update') {
            $id = $data['id'];

            // Fetch old logo path before update for cleanup
            $stmt = $pdo->prepare("SELECT logo_url FROM partners WHERE id = ?");
            $stmt->execute([$id]);
            $oldLogoUrl = $stmt->fetchColumn();

            $logo_url = saveBase64PartnerLogo($data['logo_url'] ?? '');
            $stmt = $pdo->prepare("UPDATE partners SET name=?, logo_url=?, display_order=?, is_active=? WHERE id=?");
            $stmt->execute([
                sanitizeInput($data['name']),
                $logo_url,
                (int)$data['display_order'],
                (int)$data['is_active'],
                $id
            ]);

            // Cleanup old logo file if it was replaced
            if ($oldLogoUrl && $logo_url !== $oldLogoUrl) {
                getStorage()->delete($oldLogoUrl);
            }

            logger('info', 'APPEARANCE', "Partner updated (ID: {$id}) by {$userName}");
            eh_cache_delete('homepage_boot_policy_v1', 'homepage');
            echo json_encode(['success' => true]);
        } elseif ($action === 'delete') {
            $id = $data['id'];

            // Fetch logo path before deletion for cleanup
            $stmt = $pdo->prepare("SELECT logo_url FROM partners WHERE id=?");
            $stmt->execute([$id]);
            $logoUrl = $stmt->fetchColumn();

            if ($logoUrl) {
                getStorage()->delete($logoUrl);
            }

            $stmt = $pdo->prepare("DELETE FROM partners WHERE id=?");
            $stmt->execute([$id]);

            logger('warn', 'APPEARANCE', "Partner deleted (ID: {$id}) by {$userName}");
            eh_cache_delete('homepage_boot_policy_v1', 'homepage');
            echo json_encode(['success' => true]);
        } elseif ($action === 'upload') {
            if (!isset($_FILES['logo'])) {
                throw new Exception('No logo file uploaded');
            }

            $file = $_FILES['logo'];
            $filename = uniqid('logo_') . '.' . pathinfo($file['name'], PATHINFO_EXTENSION);

            $storage = getStorage();
            $relativePath = $storage->save($file['tmp_name'], 'partners', $filename);
            $publicUrl = $storage->getUrl($relativePath);
            eh_cache_delete('homepage_boot_policy_v1', 'homepage');
            echo json_encode(['success' => true, 'url' => $publicUrl]);
        }
    }
} catch (RuntimeException $e) {
    // Thrown by the storage layer for genuine internal failures - log and
    // keep the client-facing message generic, unlike validation exceptions
    // (e.g. "No logo file uploaded") which are safe and useful to show
    // directly.
    error_log('[admin_partners] ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Request failed']);
} catch (Exception $e) {
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => $e->getMessage()]);
}
