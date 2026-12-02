<?php
// A fixed, versioned asset; no request-controlled file paths or database settings.
if (!in_array($_SERVER['REQUEST_METHOD'], ['GET','HEAD'], true)) { http_response_code(405); exit; }
header('Content-Type: image/png');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: public, max-age=86400');
if ($_SERVER['REQUEST_METHOD'] !== 'HEAD') readfile(__DIR__ . '/assets/brand/electrocom-logo.png');
