<?php
// api/upload_image.php
// Upload and optimize images

require_once __DIR__ . '/../app/db.php';
require_once __DIR__ . '/../app/security.php';
require_once __DIR__ . '/../app/image_optimizer.php';
require_once __DIR__ . '/../app/storage.php';

header('Content-Type: application/json');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'message' => 'Method Not Allowed']);
    exit;
}

// Must be authenticated
$userId = authenticate($pdo);

// Role check - this endpoint previously had none, meaning any logged-in
// customer account (not just staff) could call it directly, even though
// no UI currently does. Matches the role list used by the other generic
// content-image upload endpoints (admin_slider.php, admin_partners.php).
requireRole(['store_manager', 'marketing'], $pdo);

// Validate CSRF token
$csrfToken = getCSRFTokenFromRequest();
if (!validateCSRFToken($csrfToken)) {
    http_response_code(403);
    echo json_encode(['success' => false, 'message' => 'Invalid or expired CSRF token.']);
    exit;
}

if (!isset($_FILES['image']) || !is_uploaded_file($_FILES['image']['tmp_name'])) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => 'No image uploaded']);
    exit;
}

// Validate file upload
$allowedMimeTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
$maxSize = 10 * 1024 * 1024; // 10MB

$validatedFile = validateFileUpload($_FILES['image'], $allowedMimeTypes, $maxSize);

if (!$validatedFile) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => 'Invalid file. Only JPG, PNG, GIF, and WebP images up to 10MB are allowed.']);
    exit;
}

// Generate unique filename
$extension = function_exists('imagewebp') ? 'webp' : ['image/jpeg'=>'jpg','image/png'=>'png','image/gif'=>'gif','image/webp'=>'webp'][$validatedFile['type']];
$filename = 'img_' . bin2hex(random_bytes(16)) . '.' . $extension;

// Optimize into a local temp file first - GD/Imagick need a real filesystem
// path to write to, regardless of which storage backend ultimately holds
// the result. The storage abstraction takes over from here: local disk
// just moves this into place (unchanged from previous behavior); an
// object-storage backend uploads its bytes and removes the temp copy.
$tempDestination = sys_get_temp_dir() . '/' . $filename;

try {
    $optimizer = new ImageOptimizer();
    $success = $optimizer->optimize($validatedFile['tmp_name'], $tempDestination, true);

    if (!$success) {
        throw new RuntimeException("Unable to decode or safely process this image.");
    }

    // Optimizer may have converted to WebP - getOptimizedPath() tells us
    // which file it actually wrote.
    $optimizedTempPath = ImageOptimizer::getOptimizedPath($tempDestination);
    $finalFilename = basename($optimizedTempPath);
    $fileSize = filesize($optimizedTempPath);
    $format = pathinfo($optimizedTempPath, PATHINFO_EXTENSION);

    $storage = getStorage();
    $relativePath = $storage->save($optimizedTempPath, 'general', $finalFilename);
    $url = $storage->getUrl($relativePath);

    echo json_encode([
        'success' => true,
        'message' => 'Image uploaded and optimized successfully',
        'data' => [
            'path' => $url,
            'original_name' => $validatedFile['name'],
            'size' => $fileSize,
            'format' => $format
        ]
    ]);
} catch (Throwable $e) {
    error_log('[upload_image] ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Image processing failed']);

}

finally {
    foreach (array_unique([$tempDestination, preg_replace('/\.(jpg|jpeg|png|gif)$/i','.webp',$tempDestination)]) as $tempFile) if(is_file($tempFile)) @unlink($tempFile);
}
