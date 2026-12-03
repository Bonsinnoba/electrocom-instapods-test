<?php
require_once __DIR__ . "/../app/cors_middleware.php";
require_once __DIR__ . "/../app/db.php";
require_once __DIR__ . "/../app/security.php";
require_once __DIR__."/../app/notification_scope.php";
header("Content-Type: application/json");
header("Cache-Control: no-store");
$actor = authenticate($pdo);
$scope=notificationScope($pdo,$actor);
[$audienceWhere,$audienceArgs]=notificationPredicate($scope);
try {
    if ($_SERVER["REQUEST_METHOD"] === "GET") {
        $page = max(1, min(100000, (int) ($_GET["page"] ?? 1)));
        $archived = ($_GET["scope"] ?? "") === "archived";
        $args = array_merge([$actor],$audienceArgs);
        $where =
            "user_id=? AND $audienceWhere AND dismissed_at IS " .
            ($archived ? "NOT NULL" : "NULL");
        $q = substr(trim((string) ($_GET["q"] ?? "")), 0, 150);
        if ($q !== "") {
            $where .= " AND (title LIKE ? OR message LIKE ?)";
            $args[] = "%" . $q . "%";
            $args[] = "%" . $q . "%";
        }
        $type = $_GET["type"] ?? "";
        if (
            in_array(
                $type,
                ["order", "promo", "security", "info", "system"],
                true,
            )
        ) {
            $where .= " AND type=?";
            $args[] = $type;
        }
        $stmt = $pdo->prepare(
            "SELECT COUNT(*) FROM notifications WHERE " . $where,
        );
        $stmt->execute($args);
        $total = (int) $stmt->fetchColumn();
        $offset = ($page - 1) * 50;
        $stmt = $pdo->prepare(
            "SELECT id,title,message,type,is_read,created_at FROM notifications WHERE " .
                $where .
                " ORDER BY id DESC LIMIT 50 OFFSET $offset",
        );
        $stmt->execute($args);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        $stmt = $pdo->prepare(
            "SELECT COUNT(*) FROM notifications WHERE user_id=? AND $audienceWhere AND dismissed_at IS NULL AND is_read=0",
        );
        $stmt->execute(array_merge([$actor],$audienceArgs));
        $unread = (int) $stmt->fetchColumn();
        echo json_encode([
            "success" => true,
            "data" => $rows,
            "meta" => [
                "total" => $total,
                "unread_count" => $unread,
                "page" => $page,
                "page_size" => 50,
            ],
        ]);
        exit();
    }
    if ($_SERVER["REQUEST_METHOD"] !== "POST") {
        sendResponse(false, "Method not allowed.", null, 405);
    }
    $body = json_decode(file_get_contents("php://input"), true);
    $action = $_GET["action"] ?? ($body["action"] ?? "");
    if ($action === "mark_all_read") {
        $through = filter_var($body["through_id"] ?? null, FILTER_VALIDATE_INT);
        if (!$through || $through < 1) {
            sendResponse(
                false,
                "A notification snapshot boundary is required.",
                null,
                400,
            );
        }
        $pdo->prepare(
            "UPDATE notifications SET is_read=1 WHERE user_id=? AND id<=? AND $audienceWhere AND dismissed_at IS NULL",
        )->execute(array_merge([$actor,$through],$audienceArgs));
        sendResponse(
            true,
            "Notifications through the reviewed snapshot marked read.",
        );
    }
    if (
        !in_array($action, ["mark_read", "delete", "dismiss", "restore"], true)
    ) {
        sendResponse(false, "Invalid notification action.", null, 400);
    }
    $id = filter_var($body["id"] ?? null, FILTER_VALIDATE_INT);
    if (!$id || $id < 1) {
        sendResponse(false, "Notification ID required.", null, 400);
    }
    $stmt = $pdo->prepare(
        "SELECT id FROM notifications WHERE id=? AND user_id=? AND $audienceWhere",
    );
    $stmt->execute(array_merge([$id,$actor],$audienceArgs));
    if (!$stmt->fetchColumn()) {
        sendResponse(false, "Notification not found in your inbox.", null, 404);
    }
    $set =
        $action === "mark_read"
            ? "is_read=1"
            : ($action === "restore"
                ? "dismissed_at=NULL"
                : "dismissed_at=UTC_TIMESTAMP()");
    $pdo->prepare(
        "UPDATE notifications SET " . $set . " WHERE id=? AND user_id=? AND $audienceWhere",
    )->execute(array_merge([$id,$actor],$audienceArgs));
    sendResponse(
        true,
        $action === "mark_read"
            ? "Notification marked read."
            : ($action === "restore"
                ? "Notification restored."
                : "Notification dismissed."),
    );
} catch (Throwable $e) {
    error_log("Notification inbox: " . $e->getMessage());
    sendResponse(false, "Unable to complete this inbox action.", null, 500);
}
