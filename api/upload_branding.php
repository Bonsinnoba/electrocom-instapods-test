<?php
/**
 * upload_branding.php
 * Handles file uploads for Site Logo and Favicon.
 */

require __DIR__ . '/../app/cors_middleware.php';
require __DIR__ . '/../app/db.php';
require __DIR__ . '/../app/security.php';
require_once __DIR__ . '/../app/storage.php';

header('Content-Type: application/json');

try {
    // Authenticate and Require 'super' role
    $userId = authenticate($pdo);
    requireRole('super', $pdo);
} catch (Exception $e) {
    http_response_code(401);
    echo json_encode(['success' => false, 'message' => $e->getMessage()]);
    exit;
}

$method = $_SERVER['REQUEST_METHOD'];

if ($method !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'message' => 'Method not allowed.']);
    exit;
}

try {
    if (!isset($_FILES['file'])) {
        throw new Exception('No file was uploaded.');
    }

    $file = $_FILES['file'];
    $type = $_POST['type'] ?? 'logo'; // 'logo' or 'favicon'
    $oldPath = $_POST['oldPath'] ?? '';

    // validation
    $allowedLogoExts = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'];
    $allowedFavExts  = ['ico', 'png', 'svg'];
    
    $ext = strtolower(pathinfo($file['name'], PATHINFO_EXTENSION));
    $allowed = ($type === 'favicon') ? $allowedFavExts : $allowedLogoExts;

    if (!in_array($ext, $allowed)) {
        throw new Exception('Invalid file format. Allowed: ' . implode(', ', $allowed));
    }

    // Size limits: 2MB for logo, 500KB for favicon
    $maxSize = ($type === 'favicon') ? 500 * 1024 : 2 * 1024 * 1024;
    if ($file['size'] > $maxSize) {
        throw new Exception('File is too large. Max allowed: ' . ($maxSize / 1024) . 'KB');
    }

    $filename = $type . '_' . uniqid() . '.' . $ext;

    $storage = getStorage();
    $relativePath = $storage->save($file['tmp_name'], 'branding', $filename);
    $publicUrl = $storage->getUrl($relativePath);

    // Cleanup old file if requested. delete() already guards against a
    // relative path escaping uploads/ (e.g. via '../'), so no separate
    // containment check is needed here like the previous __DIR__-based
    // version required.
    if ($oldPath && strpos($oldPath, 'uploads/branding/') !== false) {
        $storage->delete($oldPath);
    }

    logger('info', 'SYSTEM', "Branding asset ({$type}) uploaded: {$publicUrl} by User ID {$userId}");

    echo json_encode([
        'success' => true,
        'url' => $publicUrl,
        'message' => 'File uploaded successfully.'
    ]);

} catch (RuntimeException $e) {
    // Thrown by the storage layer for genuine internal failures (failed to
    // write, object-storage upload rejected, etc.) - these can contain
    // internal paths or bucket details, so log them and keep the response
    // generic, unlike the validation exceptions below which are meant to
    // reach the client as-is.
    error_log('[upload_branding] ' . $e->getMessage());
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Upload failed']);
} catch (Exception $e) {
    // Deliberate, hand-written validation messages (bad format, too large,
    // no file uploaded) - safe and useful to show the admin directly.
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => $e->getMessage()]);
}
