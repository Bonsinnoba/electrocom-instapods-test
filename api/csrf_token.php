<?php
// api/csrf_token.php
// Generate and return CSRF token for frontend

require_once __DIR__ . '/../app/db.php';
require_once __DIR__ . '/../app/security.php';

header('Content-Type: application/json');

// Generate CSRF token
$token = generateCSRFToken();

echo json_encode([
    'success' => true,
    'data' => [
        'csrf_token' => $token
    ]
]);