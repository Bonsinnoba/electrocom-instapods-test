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

http_response_code(410);
echo json_encode(['success'=>false,'message'=>'Brand assets are managed through reviewed application releases.']);
