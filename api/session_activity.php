<?php
require_once __DIR__.'/../app/db.php';require_once __DIR__.'/../app/security.php';
if($_SERVER['REQUEST_METHOD']!=='POST')sendResponse(false,'Method not allowed.',null,405);
$actor=authenticate($pdo);$s=$GLOBALS['storefront_session']??null;
if(!$s)sendResponse(false,'A storefront session is required.',null,403);
// Server time only; a client timestamp cannot extend a session.
$update=$pdo->prepare('UPDATE storefront_sessions SET last_activity_at=UTC_TIMESTAMP() WHERE id=? AND revoked_at IS NULL AND expires_at>UTC_TIMESTAMP() AND last_activity_at>DATE_SUB(UTC_TIMESTAMP(),INTERVAL 4 HOUR)');$update->execute([$s['id']]);

require_once __DIR__.'/../app/storefront_sessions.php';
sendResponse(true,'Activity recorded.',storefrontSessionView(readStorefrontSession($pdo,$actor,$s['id'])));
