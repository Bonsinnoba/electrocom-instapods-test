<?php
require_once __DIR__ . '/app/http.php';

$uri = rawurldecode(parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) ?: '/');
// Reject hidden files, dot segments, null bytes and Windows separators.
if (str_contains($uri, "\0") || str_contains($uri, '\\') || preg_match('~(?:^|/)\.~', $uri)) {
    http_response_code(404);
    exit;
}

// Private application paths are never storefront routes or executable resources.
if (preg_match('~^/(?:app|tools|deploy|tests|vendor|PATCH_FILES)(?:/|$)|^/(?:composer\.(?:json|lock)|package(?:-lock)?\.json)$~iD',$uri)) {
    http_response_code(404); exit;
}

// Uploaded content is served through the MIME-validating media endpoint.
if (preg_match('~^/(?:api/)?uploads/(.+)$~', $uri, $match)) {
    $_GET['path'] = 'uploads/' . $match[1];
    require __DIR__ . '/api/media.php';
    exit;
}

if ($uri === '/api' || str_starts_with($uri, '/api/')) {
    // Only top-level PHP endpoints are callable. Never include SQL, backups,
    // configuration, or library subdirectories as executable PHP.
    $name = substr($uri, 5);
    if ($uri === '/api' || $uri === '/api/') $name = 'index.php';
    $file = preg_match('/^[a-z][a-z0-9_]*\.php$/i', $name)
        ? resolvePublicFile(__DIR__ . '/api', $name) : null;
    if ($file === null) {
        http_response_code(404);
        exit;
    }
    $_SERVER['SCRIPT_NAME'] = '/api/' . $name;
    $_SERVER['SCRIPT_FILENAME'] = $file;
    require_once __DIR__ . '/app/cors_middleware.php';
    if (($_SERVER['HTTP_SEC_FETCH_SITE'] ?? '') === 'cross-site' && !in_array($_SERVER['REQUEST_METHOD'], ['GET','HEAD','OPTIONS'], true)) {
        http_response_code(403);echo json_encode(['success'=>false,'message'=>'Cross-site writes are not allowed.']);exit;
    }
    header('Cache-Control: no-store');
    require $file;
    exit;
}

$file = resolvePublicFile(__DIR__ . '/public', $uri);
if ($file !== null) {
    $mime = staticMimeType($file);
    if ($mime === null) {
        http_response_code(404);
        exit;
    }
    header('Content-Type: ' . $mime);
    // Vite asset names contain a content hash; documents must revalidate releases.
    $hashed=preg_match('~/(?:assets)/[^/]+-[A-Za-z0-9_-]{8,}\.(?:js|css|woff2?)$~D',$uri);
    header($hashed ? 'Cache-Control: public, max-age=31536000, immutable' : 'Cache-Control: no-cache');
    header('Vary: Accept-Encoding');
    header('X-Content-Type-Options: nosniff');
    readfile($file);
    exit;
}

// Missing build assets are not SPA routes. Old tabs must receive a real miss
// so the client can recover to the current release instead of parsing HTML as JS.
if (preg_match('~^/(?:admin/)?assets(?:/|$)~', $uri)) {
    http_response_code(404);
    header('Cache-Control: no-store');
    header('Content-Type: text/plain; charset=utf-8');
    echo 'Asset not found';
    exit;
}

header('Content-Type: text/html');
header('Cache-Control: no-cache');
$isAdmin = $uri === '/admin' || str_starts_with($uri, '/admin/');
readfile(__DIR__ . ($isAdmin ? '/public/admin/index.html' : '/public/index.html'));
