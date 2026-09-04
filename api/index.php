<?php
// This is the API root, not an endpoint - it intentionally does nothing.
// See get_products.php, orders.php, etc. for actual API endpoints.
http_response_code(404);
header('Content-Type: application/json');
echo json_encode(['error' => 'Not found']);
