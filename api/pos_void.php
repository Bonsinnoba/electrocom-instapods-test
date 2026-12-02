<?php
require_once __DIR__ . "/../app/db.php";
require_once __DIR__ . "/../app/security.php";
requireRole(["super", "store_manager"], $pdo);
sendResponse(
    false,
    "Completed sales must use a recorded return and refund. Direct voiding is no longer available.",
    null,
    409,
);
