<?php
require_once __DIR__ . "/../app/cors_middleware.php";
require_once __DIR__ . "/../app/db.php";
require_once __DIR__ . "/../app/security.php";
require_once __DIR__ . "/../app/admin_pin_sessions.php";
header("Content-Type: application/json");
header("Cache-Control: no-store");
$userId = authenticate($pdo);
$role = getUserRole($userId, $pdo);
if (!adminInterfaceRole($role)) {
    adminSessionError("FORBIDDEN", "Staff access is required.", 403);
}
$session = $GLOBALS["admin_pin_session"] ?? null;
if (!$session) {
    adminSessionError("ADMIN_SIGN_IN_REQUIRED", "Sign in again.", 401);
}
if ($_SERVER["REQUEST_METHOD"] === "GET") {
    sendResponse(true, "Staff session status.", adminPinSessionView($session));
}
if ($_SERVER["REQUEST_METHOD"] !== "POST") {
    sendResponse(false, "Method not allowed.", null, 405);
}
$body = json_decode(file_get_contents("php://input"), true);
$action = is_array($body) ? $body["action"] ?? "" : "";
if (
    !in_array($action, ["activity", "lock", "unlock", "setup", "change", "shared_device"], true)
) {
    sendResponse(false, "Unsupported session action.", null, 400);
}
if ($action === "activity" || $action === "lock") {
    if ($session["state"] !== "unlocked" && $action === "activity") {
        adminSessionError(
            $session["state"] === "setup_required"
                ? "ADMIN_PIN_SETUP_REQUIRED"
                : "ADMIN_PIN_LOCKED",
            "Unlock your workspace before continuing.",
        );
    }
    if ($action === "activity") {
        $pdo->prepare(
            "UPDATE admin_pin_sessions SET last_activity_at=? WHERE id=? AND locked_at IS NULL",
        )->execute([gmdate("Y-m-d H:i:s"), $session["id"]]);
    } else {
        $pdo->prepare(
            "UPDATE admin_pin_sessions SET locked_at=COALESCE(locked_at,?) WHERE id=?",
        )->execute([gmdate("Y-m-d H:i:s"), $session["id"]]);
    }
    sendResponse(
        true,
        "Session updated.",
        adminPinSessionView(
            readAdminPinSession($pdo, $userId, $session["id"], true),
        ),
    );
}
if($action==='shared_device'){
    if($session['state']!=='unlocked')adminSessionError('ADMIN_PIN_LOCKED','Unlock your workspace first.');
    checkRateLimit($pdo,5,300,'shared_device_mode');$q=$pdo->prepare('SELECT password_hash FROM users WHERE id=?');$q->execute([$userId]);$hash=$q->fetchColumn();
    if(!is_bool($body['shared']??null)||!is_string($body['password']??null)||strlen($body['password'])>1024||!verifyPassword($body['password'],$hash))sendResponse(false,'Verify your password to change this device mode.',null,403);
    $pdo->prepare('UPDATE admin_pin_sessions SET idle_seconds=?,last_activity_at=? WHERE id=? AND user_id=?')->execute([$body['shared']?300:1800,gmdate('Y-m-d H:i:s'),$session['id'],$userId]);
    sendResponse(true,'Device lock policy updated.',adminPinSessionView(readAdminPinSession($pdo,$userId,$session['id'],true)));
}
$pin = $body["pin"] ?? "";
if (!is_string($pin) || !preg_match('/^[0-9]{6}$/D', $pin)) {
    sendResponse(false, "Enter exactly six digits.", null, 400);
}
if (
    in_array($action, ["setup", "change"], true) &&
    (!is_string($body["confirm_pin"] ?? null) || $pin !== $body["confirm_pin"])
) {
    sendResponse(false, "The PIN confirmation does not match.", null, 400);
}
try {
    try {
        $pdo->prepare(
            "INSERT INTO admin_pin_attempts (user_id) VALUES (?)",
        )->execute([$userId]);
    } catch (PDOException $e) {
        if ((string) $e->getCode() !== "23000") {
            throw $e;
        }
    }
    $pdo->beginTransaction();
    // Account-wide throttle survives new sessions and prevents parallel guessing.
    $stmt = $pdo->prepare(
        "SELECT * FROM admin_pin_attempts WHERE user_id=? FOR UPDATE",
    );
    $stmt->execute([$userId]);
    $attempts = $stmt->fetch(PDO::FETCH_ASSOC);
    if (
        $attempts["blocked_until"] &&
        strtotime($attempts["blocked_until"] . " UTC") > time()
    ) {
        $pdo->rollBack();
        adminSessionError(
            "ADMIN_PIN_RATE_LIMITED",
            "Too many attempts. Wait five minutes before trying again.",
            429,
        );
    }
    $stmt = $pdo->prepare(
        "SELECT * FROM admin_pin_sessions WHERE id=? AND user_id=? FOR UPDATE",
    );
    $stmt->execute([$session["id"], $userId]);
    $current = $stmt->fetch(PDO::FETCH_ASSOC);
    if (
        !$current ||
        $current["revoked_at"] ||
        strtotime($current["expires_at"] . " UTC") <= time()
    ) {
        $pdo->rollBack();
        adminSessionError("ADMIN_SESSION_EXPIRED", "Sign in again.", 401);
    }
    $stmt = $pdo->prepare(
        "SELECT * FROM admin_pin_credentials WHERE user_id=? FOR UPDATE",
    );
    $stmt->execute([$userId]);
    $credential = $stmt->fetch(PDO::FETCH_ASSOC);
    if ($action === "setup" && $credential) {
        $pdo->rollBack();
        sendResponse(
            false,
            "A PIN already exists. Unlock or use password-verified reset.",
            null,
            409,
        );
    }
    if (($action === "unlock" || $action === "change") && !$credential) {
        $pdo->rollBack();
        adminSessionError("ADMIN_PIN_SETUP_REQUIRED", "Create your PIN first.");
    }
    if ($action === "unlock") {
        $valid = verifyPassword($pin, $credential["pin_hash"]);
    } else {
        $password = $body["password"] ?? "";
        $stmt = $pdo->prepare("SELECT password_hash FROM users WHERE id=?");
        $stmt->execute([$userId]);
        $hash = $stmt->fetchColumn();
        $valid =
            is_string($password) &&
            strlen($password) <= 1024 &&
            is_string($hash) &&
            verifyPassword($password, $hash);
    }
    if (!$valid) {
        $count =
            $attempts["blocked_until"] &&
            strtotime($attempts["blocked_until"] . " UTC") <= time()
                ? 1
                : (int) $attempts["failed_attempts"] + 1;
        $blocked = $count >= 5 ? gmdate("Y-m-d H:i:s", time() + 300) : null;
        $pdo->prepare(
            "UPDATE admin_pin_attempts SET failed_attempts=?,blocked_until=? WHERE user_id=?",
        )->execute([$count, $blocked, $userId]);
        $pdo->prepare(
            "INSERT INTO admin_pin_audit (user_id,session_id,action) VALUES (?,?,?)",
        )->execute([$userId, $session["id"], "verification_failed"]);
        $pdo->commit();
        adminSessionError(
            $blocked ? "ADMIN_PIN_RATE_LIMITED" : "ADMIN_PIN_INCORRECT",
            $blocked
                ? "Too many attempts. Wait five minutes before trying again."
                : ($action === "unlock"
                    ? "Incorrect PIN."
                    : "Incorrect account password."),
            $blocked ? 429 : 400,
        );
    }
    $version = $credential ? (int) $credential["version"] : 1;
    if ($action !== "unlock") {
        $hash = hashPassword($pin);
        if ($credential) {
            $version++;
            $pdo->prepare(
                "UPDATE admin_pin_credentials SET pin_hash=?,version=?,updated_at=? WHERE user_id=?",
            )->execute([$hash, $version, gmdate("Y-m-d H:i:s"), $userId]);
        } else {
            $pdo->prepare(
                "INSERT INTO admin_pin_credentials (user_id,pin_hash,version,updated_at) VALUES (?,?,?,?)",
            )->execute([$userId, $hash, $version, gmdate("Y-m-d H:i:s")]);
        }
        // Other devices must unlock using the new PIN. Never disclose or store it in audit records.
        $pdo->prepare(
            "UPDATE admin_pin_sessions SET locked_at=COALESCE(locked_at,?) WHERE user_id=? AND id<>? AND revoked_at IS NULL",
        )->execute([gmdate("Y-m-d H:i:s"), $userId, $session["id"]]);
    }
    $pdo->prepare(
        "UPDATE admin_pin_attempts SET failed_attempts=0,blocked_until=NULL WHERE user_id=?",
    )->execute([$userId]);
    $pdo->prepare(
        "UPDATE admin_pin_sessions SET locked_at=NULL,last_activity_at=?,pin_version=? WHERE id=?",
    )->execute([gmdate("Y-m-d H:i:s"), $version, $session["id"]]);
    $pdo->prepare(
        "INSERT INTO admin_pin_audit (user_id,session_id,action) VALUES (?,?,?)",
    )->execute([$userId, $session["id"], $action]);
    $pdo->commit();
    sendResponse(
        true,
        "Workspace unlocked.",
        adminPinSessionView(
            readAdminPinSession($pdo, $userId, $session["id"], true),
        ),
    );
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log("Staff PIN action failed.");
    sendResponse(
        false,
        "Unable to update the staff session. Please retry.",
        null,
        500,
    );
}
