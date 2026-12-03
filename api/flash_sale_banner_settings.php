<?php
require_once __DIR__ . '/../app/db.php';
require_once __DIR__ . '/../app/security.php';
require_once __DIR__ . '/../app/cache.php';
require_once __DIR__ . '/../app/promotion_settings.php';

header('Content-Type: application/json');
$method = $_SERVER['REQUEST_METHOD'];
if ($method !== 'GET' && $method !== 'POST') sendResponse(false, 'Method not allowed', null, 405);

// Every write is protected, including requests that omit ?admin=true.
if ($method === 'POST' || ($_GET['admin'] ?? '') === 'true') {
    try {
        authenticate();
        requireRole(['super', 'store_manager', 'marketing'], $pdo);
    } catch (Exception $error) {
        sendResponse(false, 'Unauthorized', null, 401);
    }
}

try {
    if ($method === 'GET') sendResponse(true, 'Settings fetched successfully', homepagePromotionSettings($pdo));
    $data = json_decode(file_get_contents('php://input'), true);
    if (!is_array($data) || array_is_list($data)) throw new InvalidArgumentException('A settings object is required.');
    $settings = validatePromotionSettings($data);
    if (!$settings) throw new InvalidArgumentException('No valid fields to update.');
    $pdo->beginTransaction();
    if (!$pdo->query('SELECT id FROM flash_sale_banner_settings WHERE id=1')->fetchColumn()) {
        $pdo->exec('INSERT INTO flash_sale_banner_settings (id) VALUES (1)');
    }
    $assignments = implode(', ', array_map(static fn($key) => "$key = ?", array_keys($settings)));
    $statement = $pdo->prepare('UPDATE flash_sale_banner_settings SET ' . $assignments . ' WHERE id=1');
    $statement->execute(array_values($settings));
    $pdo->commit();
    eh_cache_delete('homepage_boot_policy_v1', 'homepage');
        eh_cache_delete('homepage_boot_media_v1', 'homepage');
    sendResponse(true, 'Settings updated successfully', homepagePromotionSettings($pdo));
} catch (InvalidArgumentException $error) {
    sendResponse(false, $error->getMessage(), null, 400);
} catch (PDOException $error) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    sendDatabaseError($error, 'Unable to save promotional carousel settings.');
}
