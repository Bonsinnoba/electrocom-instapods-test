<?php
/** HTTP boundary helpers with no configuration or database side effects. */
function requireCli(): void
{
    if (PHP_SAPI !== 'cli') {
        http_response_code(403);
        header('Content-Type: application/json');
        echo json_encode(['success' => false, 'message' => 'Forbidden']);
        exit;
    }
}

function resolvePublicFile(string $root, string $path): ?string
{
    $root = realpath($root);
    $file = $root === false ? false : realpath($root . '/' . ltrim($path, '/'));
    if ($file === false || !is_file($file) || !str_starts_with($file, $root . DIRECTORY_SEPARATOR)) return null;
    return $file;
}

function staticMimeType(string $file): ?string
{
    return [
        'js' => 'application/javascript', 'css' => 'text/css', 'html' => 'text/html',
        'png' => 'image/png', 'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg',
        'gif' => 'image/gif', 'webp' => 'image/webp', 'svg' => 'image/svg+xml',
        'ico' => 'image/x-icon', 'woff' => 'font/woff', 'woff2' => 'font/woff2',
        'ttf' => 'font/ttf', 'eot' => 'application/vnd.ms-fontobject',
        'txt' => 'text/plain', 'json' => 'application/json', 'webmanifest' => 'application/manifest+json',
        'pdf' => 'application/pdf', 'mp4' => 'video/mp4', 'webm' => 'video/webm',
    ][strtolower(pathinfo($file, PATHINFO_EXTENSION))] ?? null;
}
