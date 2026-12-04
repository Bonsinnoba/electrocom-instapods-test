<?php
/** Server-owned staff sessions. Polling and token rotation never extend activity. */
const ADMIN_SESSION_SECONDS = 7 * 60 * 60;
const ADMIN_PIN_IDLE_SECONDS = 30 * 60;
function adminInterfaceRole(string $role): bool
{
    return in_array(
        $role,
        [
            "super",
            "store_manager",
            "marketing",
            "accountant",
            "picker",
            "pos_cashier",
            "admin",
            "staff",
        ],
        true,
    );
}
function adminSessionError(
    string $code,
    string $message,
    int $status = 423,
): never {
    http_response_code($status);
    header("Content-Type: application/json");
    echo json_encode([
        "success" => false,
        "code" => $code,
        "message" => $message,
    ]);
    exit();
}
function createAdminPinSession(
    PDO $pdo,
    int $userId,
    string $refreshToken,
): string {
    $id = bin2hex(random_bytes(32));
    $stmt = $pdo->prepare(
        "SELECT version FROM admin_pin_credentials WHERE user_id=?",
    );
    $stmt->execute([$userId]);
    $version = $stmt->fetchColumn();
    $now = gmdate("Y-m-d H:i:s");
    $expires = gmdate("Y-m-d H:i:s", time() + ADMIN_SESSION_SECONDS);
    $pdo->prepare(
        "INSERT INTO admin_pin_sessions (id,user_id,refresh_hash,created_at,expires_at,last_activity_at,pin_version) VALUES (?,?,?,?,?,?,?)",
    )->execute([
        $id,
        $userId,
        hash("sha256", $refreshToken),
        $now,
        $expires,
        $now,
        $version === false ? 0 : (int) $version,
    ]);
    return $id;
}
function readAdminPinSession(
    PDO $pdo,
    int $userId,
    ?string $sid,
    bool $allowLocked = false,
): array {
    if (!$sid) {
        adminSessionError(
            "ADMIN_SIGN_IN_REQUIRED",
            "Sign in again to start a secure staff session.",
            401,
        );
    }
    $stmt = $pdo->prepare(
        "SELECT * FROM admin_pin_sessions WHERE id=? AND user_id=?",
    );
    $stmt->execute([$sid, $userId]);
    $session = $stmt->fetch(PDO::FETCH_ASSOC);
    if (
        !$session ||
        $session["revoked_at"] ||
        strtotime($session["expires_at"] . " UTC") <= time()
    ) {
        adminSessionError(
            "ADMIN_SESSION_EXPIRED",
            "Your seven-hour session has ended. Sign in again.",
            401,
        );
    }
    $stmt = $pdo->prepare(
        "SELECT version FROM admin_pin_credentials WHERE user_id=?",
    );
    $stmt->execute([$userId]);
    $version = $stmt->fetchColumn();
    $setup = $version === false;
    $locked =
        $session["locked_at"] !== null ||
        time() - strtotime($session["last_activity_at"] . " UTC") >=
            min(ADMIN_PIN_IDLE_SECONDS,max(300,(int)($session['idle_seconds']??ADMIN_PIN_IDLE_SECONDS))) ||
        (!$setup && (int) $session["pin_version"] !== (int) $version);
    if ($locked && !$session["locked_at"]) {
        $pdo->prepare(
            "UPDATE admin_pin_sessions SET locked_at=COALESCE(locked_at,?) WHERE id=?",
        )->execute([gmdate("Y-m-d H:i:s"), $sid]);
        $session["locked_at"] = gmdate("Y-m-d H:i:s");
    }
    $session["state"] = $setup
        ? "setup_required"
        : ($locked
            ? "locked"
            : "unlocked");
    if (!$allowLocked && $session["state"] !== "unlocked") {
        adminSessionError(
            $setup ? "ADMIN_PIN_SETUP_REQUIRED" : "ADMIN_PIN_LOCKED",
            $setup
                ? "Create your personal six-digit PIN to continue."
                : "Your workspace is locked. Enter your PIN to continue.",
        );
    }
    return $session;
}
function adminPinSessionView(array $session): array
{
    return [
        "state" => $session["state"],
        "expires_at" => strtotime($session["expires_at"] . " UTC") * 1000,
        "lock_at" =>
            strtotime($session["last_activity_at"] . " UTC") * 1000 +
            min(ADMIN_PIN_IDLE_SECONDS,max(300,(int)($session['idle_seconds']??ADMIN_PIN_IDLE_SECONDS))) * 1000,
        'shared_device'=>(int)($session['idle_seconds']??ADMIN_PIN_IDLE_SECONDS)===300,
        "server_time" => time() * 1000,
    ];
}
