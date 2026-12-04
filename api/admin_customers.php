<?php
require __DIR__ . "/../app/cors_middleware.php";
require __DIR__ . "/../app/db.php";
require __DIR__ . "/../app/security.php";
header("Content-Type: application/json");
function accountReply($success, $message, $data = null, $status = 200)
{
    http_response_code($status);
    echo json_encode([
        "success" => $success,
        "message" => $message,
        "data" => $data,
    ]);
    exit();
}
$actor = authenticate($pdo);
$role = getUserRole($actor, $pdo);
$method = $_SERVER["REQUEST_METHOD"];
if ($method === "GET") {
    requireRole(["super", "store_manager", "accountant"], $pdo);
    $all = ($_GET["scope"] ?? "") === "all";
    if ($all && $role !== "super") {
        accountReply(
            false,
            "Only a super administrator can view staff accounts.",
            null,
            403,
        );
    }
    $id = filter_var($_GET["id"] ?? 0, FILTER_VALIDATE_INT);
    $where = $all ? "1=1" : "(u.role = 'customer' OR EXISTS(SELECT 1 FROM orders shopper_order WHERE shopper_order.user_id=u.id))";
    $args = [];
    if ($id) {
        $where .= " AND u.id = ?";
        $args[] = $id;
    }
    $stmt = $pdo->prepare("SELECT u.id,u.name,u.email,u.phone,u.address,u.role,u.status,u.created_at,u.admin_version,
        (SELECT COUNT(*) FROM orders o WHERE o.user_id=u.id) AS orders_count,
        (SELECT COALESCE(SUM(o.total_amount),0) FROM orders o WHERE o.user_id=u.id AND o.status IN ('processing','shipped','delivered','completed') AND COALESCE(o.payment_method,'')<>'simulation') AS paid_order_value
        FROM users u WHERE $where ORDER BY u.created_at DESC,u.id DESC");
    $stmt->execute($args);
    $users = $stmt->fetchAll(PDO::FETCH_ASSOC);
    if (!$id) {
        accountReply(true, "Accounts loaded.", $users);
    }
    if (!$users) {
        accountReply(false, "Account not found in this workspace.", null, 404);
    }
    $stmt = $pdo->prepare(
        "SELECT id,order_number,status,total_amount,created_at FROM orders WHERE user_id=? ORDER BY created_at DESC,id DESC LIMIT 50",
    );
    $stmt->execute([$id]);
    $user = $users[0];
    $user["orders"] = $stmt->fetchAll(PDO::FETCH_ASSOC);
    $stmt = $pdo->prepare(
        "SELECT actor_id,action,previous_value,new_value,reason,created_at FROM account_access_audit WHERE target_id=? ORDER BY id DESC LIMIT 20",
    );
    $stmt->execute([$id]);
    $history = $stmt->fetchAll(PDO::FETCH_ASSOC);
    $user["access_history"] = ($user['role']==='customer' || ($all && $role==='super')) ? $history : [];
    accountReply(true, "Account loaded.", $user);
}
if ($method !== "POST") {
    accountReply(false, "Method not allowed.", null, 405);
}
requireRole(["super", "store_manager"], $pdo);
$body = json_decode(file_get_contents("php://input"), true);
if (!is_array($body)) {
    accountReply(false, "A JSON object is required.", null, 400);
}
$action = $body["action"] ?? "";
if (!in_array($action, ["set_status", "set_role"], true)) {
    accountReply(
        false,
        "Use a reviewed status or role change. Account erasure is a separate privacy workflow.",
        null,
        400,
    );
}
if ($action === "set_role" && $role !== "super") {
    accountReply(
        false,
        "Only a super administrator can assign roles.",
        null,
        403,
    );
}
$id = filter_var($body["id"] ?? null, FILTER_VALIDATE_INT);
$version = filter_var($body["expected_version"] ?? null, FILTER_VALIDATE_INT);
$reason = trim((string) ($body["reason"] ?? ""));
if (
    !$id ||
    $version === false ||
    $version === null ||
    $version < 0 ||
    strlen($reason) < 8 ||
    strlen($reason) > 500
) {
    accountReply(
        false,
        "A target, current version and reason (8-500 characters) are required.",
        null,
        400,
    );
}
if ($id === $actor) {
    accountReply(
        false,
        "You cannot change your own account access.",
        null,
        403,
    );
}
$value = $action === "set_role" ? $body["role"] ?? "" : $body["status"] ?? "";
$allowed =
    $action === "set_role"
        ? [
            "customer",
            "super",
            "store_manager",
            "marketing",
            "accountant",
            "picker",
        ]
        : ["Active", "Suspended"];
if (!is_string($value) || !in_array($value, $allowed, true)) {
    accountReply(false, "Unsupported role or status.", null, 400);
}
try {
    $pdo->beginTransaction();
    // All access changes lock the same administrators first, in stable order.
    // This serializes concurrent demotions and prevents loss of the last active super.
    $supers = $pdo
        ->query(
            "SELECT id,status FROM users WHERE role='super' ORDER BY id FOR UPDATE",
        )
        ->fetchAll(PDO::FETCH_ASSOC);
    $checkActor = $pdo->prepare(
        "SELECT role,status FROM users WHERE id=? FOR UPDATE",
    );
    $checkActor->execute([$actor]);
    $currentActor = $checkActor->fetch(PDO::FETCH_ASSOC);
    if (
        !$currentActor ||
        $currentActor["role"] !== $role ||
        $currentActor["status"] !== "Active"
    ) {
        $pdo->rollBack();
        accountReply(false, "Your access changed. Sign in again.", null, 403);
    }
    $stmt = $pdo->prepare(
        "SELECT id,email,role,status,admin_version FROM users WHERE id=? FOR UPDATE",
    );
    $stmt->execute([$id]);
    $target = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$target) {
        $pdo->rollBack();
        accountReply(false, "Account not found.", null, 404);
    }
    if ($role !== "super" && $target["role"] !== "customer") {
        $pdo->rollBack();
        accountReply(
            false,
            "Managers can moderate customer accounts only.",
            null,
            403,
        );
    }
    if (!in_array($target["status"], ["Active", "Suspended"], true)) {
        $pdo->rollBack();
        accountReply(
            false,
            "This account is closed and cannot be reactivated here.",
            null,
            409,
        );
    }
    if ((int) $target["admin_version"] !== $version) {
        $pdo->rollBack();
        accountReply(
            false,
            "This account changed. Close this review and refresh before trying again.",
            null,
            409,
        );
    }
    if (
        !hash_equals(
            (string) $target["email"],
            (string) ($body["confirm_email"] ?? ""),
        )
    ) {
        $pdo->rollBack();
        accountReply(
            false,
            "Enter the target account email to confirm this change.",
            null,
            400,
        );
    }
    $column = $action === "set_role" ? "role" : "status";
    if ($target[$column] === $value) {
        $pdo->rollBack();
        accountReply(
            false,
            "The account already has this value. Refresh the list.",
            null,
            409,
        );
    }
    $removingSuper =
        $target["role"] === "super" &&
        $target["status"] === "Active" &&
        (($column === "role" && $value !== "super") ||
            ($column === "status" && $value !== "Active"));
    if (
        $removingSuper &&
        count(array_filter($supers, fn($u) => $u["status"] === "Active")) <= 1
    ) {
        $pdo->rollBack();
        accountReply(
            false,
            "At least one active super administrator must remain.",
            null,
            409,
        );
    }
    $stmt = $pdo->prepare(
        "UPDATE users SET $column=?,admin_version=admin_version+1,auth_version=auth_version+1 WHERE id=?",
    );
    $stmt->execute([$value, $id]);
    $pdo->prepare(
        "UPDATE refresh_tokens SET is_revoked=1,revoked_at=NOW() WHERE user_id=? AND is_revoked=0",
    )->execute([$id]);
    // Provisioned by CLI; no DDL or best-effort audit inside this transaction.
    $pdo->prepare(
        "INSERT INTO account_access_audit (actor_id,target_id,action,previous_value,new_value,reason) VALUES (?,?,?,?,?,?)",
    )->execute([$actor, $id, $action, $target[$column], $value, $reason]);
    $pdo->prepare('UPDATE admin_pin_sessions SET revoked_at=NOW() WHERE user_id=?')->execute([$id]);
    $pdo->commit();
    accountReply(
        true,
        "Account access updated. Existing refresh sessions were revoked.",
        ["id" => $id, $column => $value, "admin_version" => $version + 1],
    );
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log("Account access update failed: " . $e->getMessage());
    accountReply(
        false,
        "Account access could not be updated. Refresh and try again.",
        null,
        500,
    );
}
