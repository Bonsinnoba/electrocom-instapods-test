<?php
require_once __DIR__ . "/../app/cors_middleware.php";
require_once __DIR__ . "/../app/db.php";
require_once __DIR__ . "/../app/security.php";
require_once __DIR__ . "/../app/staff_workflows.php";
require_once __DIR__ . "/../app/homepage_media.php";
header("Content-Type: application/json");
header("Cache-Control: no-store");
$actor = requireRole(RBAC_ALL_ADMINS, $pdo);
$role = getUserRole($actor, $pdo);
$action = $_GET["action"] ?? "";
$newFile = null;
try {
    if ($_SERVER["REQUEST_METHOD"] === "GET") {
        if ($action === "staff") {
            $stmt = $pdo->prepare(
                "SELECT u.id,u.name,u.role,u.status FROM users u WHERE u.id<>? AND ((u.status='Active' AND u.role IN ('super','store_manager','marketing','accountant','picker')) OR EXISTS(SELECT 1 FROM admin_messages m WHERE (m.sender_id=? AND m.receiver_id=u.id) OR (m.sender_id=u.id AND m.receiver_id=?))) ORDER BY u.name,u.id",
            );
            $stmt->execute([$actor, $actor, $actor]);
            sendResponse(
                true,
                "Staff directory loaded.",
                $stmt->fetchAll(PDO::FETCH_ASSOC),
            );
        }
        if ($action === "attachment") {
            $id = adminWholeNumber($_GET["message_id"] ?? null, "Message", 1);
            $stmt = $pdo->prepare("SELECT * FROM admin_messages WHERE id=?");
            $stmt->execute([$id]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            if (
                !$row ||
                !staffCanRead($row, $actor) ||
                $row["deleted_at"] !== null ||
                empty($row["attachment_url"])
            ) {
                sendResponse(
                    false,
                    "Attachment not found in your conversations.",
                    null,
                    404,
                );
            }
            $path = $row["attachment_url"];
            if (
                preg_match(
                    '~^private-chat/([a-f0-9]{32}\.(?:png|jpg|webp|gif))$~D',
                    $path,
                    $m,
                )
            ) {
                $root = realpath(__DIR__ . "/data/chat_images");
                $file = realpath(__DIR__ . "/data/chat_images/" . $m[1]);
            } elseif (
                preg_match(
                    '~^(?:api/)?uploads/chat/([a-zA-Z0-9_.-]+)$~D',
                    $path,
                    $m,
                )
            ) {
                $root = realpath(__DIR__ . "/uploads/chat");
                $file = realpath(__DIR__ . "/uploads/chat/" . $m[1]);
            } else {
                sendResponse(false, "Attachment is unavailable.", null, 404);
            }
            if (
                !$root ||
                !$file ||
                !is_file($file) ||
                !str_starts_with($file, $root . DIRECTORY_SEPARATOR)
            ) {
                sendResponse(false, "Attachment is unavailable.", null, 404);
            }
            $mime = new finfo(FILEINFO_MIME_TYPE)->file($file);
            if (
                !in_array(
                    $mime,
                    ["image/png", "image/jpeg", "image/webp", "image/gif"],
                    true,
                )
            ) {
                sendResponse(false, "Unsupported attachment.", null, 415);
            }
            header("Content-Type: " . $mime);
            header("X-Content-Type-Options: nosniff");
            header(
                'Content-Disposition: attachment; filename="staff-image.' .
                    pathinfo($file, PATHINFO_EXTENSION) .
                    '"',
            );
            readfile($file);
            exit();
        }
        if ($action !== "history") {
            sendResponse(false, "Invalid chat request.", null, 400);
        }
        $with = $_GET["with_user"] ?? "global";
        $other =
            $with === "global"
                ? null
                : adminWholeNumber($with, "Staff member", 1);
        if ($other === $actor) {
            sendResponse(false, "Choose another staff member.", null, 400);
        }
        $args = $other === null ? [] : [$actor, $other, $other, $actor];
        $where =
            $other === null
                ? "m.receiver_id IS NULL"
                : "((m.sender_id=? AND m.receiver_id=?) OR (m.sender_id=? AND m.receiver_id=?))";
        $before = isset($_GET["before_id"])
            ? adminWholeNumber($_GET["before_id"], "Cursor", 1)
            : null;
        if ($before !== null) {
            $where .= " AND m.id<?";
            $args[] = $before;
        }
        $stmt = $pdo->prepare(
            "SELECT m.*,u.name sender_name FROM admin_messages m LEFT JOIN users u ON u.id=m.sender_id WHERE " .
                $where .
                " ORDER BY m.id DESC LIMIT 51",
        );
        $stmt->execute($args);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        $more = count($rows) > 50;
        $rows = array_slice($rows, 0, 50);
        $next = $more ? (int) end($rows)["id"] : null;
        $rows = array_reverse($rows);
        $replyStmt = $pdo->prepare(
            "SELECT m.id,m.sender_id,m.receiver_id,m.message,m.deleted_at,u.name sender_name FROM admin_messages m LEFT JOIN users u ON u.id=m.sender_id WHERE m.id=?",
        );
        foreach ($rows as &$row) {
            $row["has_attachment"] =
                !empty($row["attachment_url"]) && $row["deleted_at"] === null;
            unset($row["attachment_url"]);
            $row["reply"] = null;
            if ($row["reply_to_id"]) {
                $replyStmt->execute([$row["reply_to_id"]]);
                $reply = $replyStmt->fetch(PDO::FETCH_ASSOC);
                if (
                    $reply &&
                    staffCanRead($reply, $actor) &&
                    staffThread($reply) === staffThread($row)
                ) {
                    $row["reply"] = [
                        "id" => $reply["id"],
                        "sender_name" => $reply["sender_name"],
                        "message" =>
                            $reply["deleted_at"] === null
                                ? mb_substr($reply["message"], 0, 200)
                                : "Message removed",
                    ];
                }
            }
            if ($row["deleted_at"] !== null) {
                $row["message"] = "Message removed";
                $row["is_pinned"] = 0;
            }
            $row["can_remove"] =
                $row["deleted_at"] === null &&
                ((int) $row["sender_id"] === $actor ||
                    ($row["receiver_id"] === null && $role === "super"));
        }
        $pinned =
            $other === null
                ? $pdo
                    ->query(
                        "SELECT m.id,m.message,m.sender_id,m.admin_version,m.is_pinned,m.created_at,u.name sender_name FROM admin_messages m LEFT JOIN users u ON u.id=m.sender_id WHERE m.receiver_id IS NULL AND m.is_pinned=1 AND m.deleted_at IS NULL ORDER BY m.id DESC LIMIT 10",
                    )
                    ->fetchAll(PDO::FETCH_ASSOC)
                : [];
        sendResponse(true, "Conversation loaded.", [
            "items" => $rows,
            "pinned" => $pinned,
            "next_cursor" => $next,
            "thread" => $other === null ? "global" : (string) $other,
            "can_pin" =>
                in_array($role, ["super", "store_manager"], true) &&
                $other === null,
        ]);
    }
    if ($_SERVER["REQUEST_METHOD"] !== "POST") {
        sendResponse(false, "Method not allowed.", null, 405);
    }
    $raw = file_get_contents(
        "php://input",
        false,
        null,
        0,
        8 * 1024 * 1024 + 1,
    );
    if (strlen($raw) > 8 * 1024 * 1024) {
        sendResponse(false, "Chat request is too large.", null, 413);
    }
    $body = json_decode($raw, true);
    if (!is_array($body)) {
        throw new InvalidArgumentException("A JSON object is required.");
    }
    if (!empty($body["send_email"]) || !empty($body["send_sms"])) {
        throw new InvalidArgumentException(
            "Chat does not send email/SMS. Use reviewed broadcasts.",
        );
    }
    if ($action === "mark_read") {
        $other = adminWholeNumber(
            $body["with_user"] ?? null,
            "Staff member",
            1,
        );
        $through = adminWholeNumber(
            $body["through_id"] ?? null,
            "Read boundary",
            1,
        );
        $pdo->prepare(
            "UPDATE admin_messages SET is_read=1 WHERE sender_id=? AND receiver_id=? AND id<=?",
        )->execute([$other, $actor, $through]);
        sendResponse(true, "Conversation snapshot marked read.");
    }
    if (!in_array($action, ["send", "pin", "remove"], true)) {
        throw new InvalidArgumentException(
            "Use send, reviewed pin or reviewed removal.",
        );
    }
    $operation = staffOperation($pdo, $actor, $body, "chat:" . $action);
    if ($action === "send") {
        $other =
            ($body["receiver_id"] ?? "global") === "global"
                ? null
                : adminWholeNumber($body["receiver_id"], "Recipient", 1);
        if ($other !== null) {
            $stmt = $pdo->prepare(
                "SELECT id FROM users WHERE id=? AND status='Active' AND role IN ('super','store_manager','marketing','accountant','picker')",
            );
            $stmt->execute([$other]);
            if ($other === $actor || !$stmt->fetchColumn()) {
                throw new InvalidArgumentException(
                    "Recipient must be another active staff member.",
                );
            }
        }
        $message = homepageText($body["message"] ?? "", "message", 4000);
        $attachment = $body["attachment_base64"] ?? null;
        if ($message === "" && empty($attachment)) {
            throw new InvalidArgumentException(
                "Write a message or attach an image.",
            );
        }
        $replyId = empty($body["reply_to_id"])
            ? null
            : adminWholeNumber($body["reply_to_id"], "Reply message", 1);
        if ($replyId) {
            $stmt = $pdo->prepare(
                "SELECT * FROM admin_messages WHERE id=? FOR UPDATE",
            );
            $stmt->execute([$replyId]);
            $reply = $stmt->fetch(PDO::FETCH_ASSOC);
            $thread = ["sender_id" => $actor, "receiver_id" => $other];
            if (
                !$reply ||
                !staffCanRead($reply, $actor) ||
                staffThread($reply) !== staffThread($thread) ||
                $reply["deleted_at"] !== null
            ) {
                throw new InvalidArgumentException(
                    "Reply must reference a visible message in this conversation.",
                );
            }
        }
        $stored = null;
        if (!empty($attachment)) {
            if (!is_string($attachment)) {
                throw new InvalidArgumentException("Invalid image attachment.");
            }
            $image = homepageUpload($attachment, false);
            $dir = __DIR__ . "/data/chat_images";
            if (!is_dir($dir) && !mkdir($dir, 0700, true)) {
                throw new RuntimeException("Cannot prepare image storage.");
            }
            $filename = bin2hex(random_bytes(16)) . "." . $image["extension"];
            $newFile = $dir . "/" . $filename;
            if (
                file_put_contents($newFile, $image["bytes"], LOCK_EX) !==
                strlen($image["bytes"])
            ) {
                throw new RuntimeException("Cannot save image.");
            }
            chmod($newFile, 0600);
            $stored = "private-chat/" . $filename;
        }
        $pdo->prepare(
            "INSERT INTO admin_messages(sender_id,receiver_id,message,attachment_url,reply_to_id) VALUES(?,?,?,?,?)",
        )->execute([$actor, $other, $message, $stored, $replyId]);
        $id = (int) $pdo->lastInsertId();
        $pdo->prepare(
            "INSERT INTO staff_workflow_operations(operation_key,actor_id,request_hash,result_json) VALUES(?,?,?,?)",
        )->execute([
            $operation[0],
            $actor,
            $operation[1],
            json_encode(["message_id" => $id]),
        ]);
        $pdo->commit();
        $newFile = null;
        sendResponse(
            true,
            "Message recorded. No external messages were sent.",
            ["message_id" => $id],
        );
    }
    $id = adminWholeNumber($body["message_id"] ?? null, "Message", 1);
    $reason = workflowReason($body);
    if (($body["reviewed"] ?? false) !== true) {
        throw new InvalidArgumentException("Review this message action.");
    }
    $stmt = $pdo->prepare("SELECT * FROM admin_messages WHERE id=? FOR UPDATE");
    $stmt->execute([$id]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$row || !staffCanRead($row, $actor)) {
        $pdo->rollBack();
        sendResponse(
            false,
            "Message not found in your conversations.",
            null,
            404,
        );
    }
    if (
        (int) $row["admin_version"] !==
            adminWholeNumber(
                $body["expected_version"] ?? null,
                "Message version",
            ) ||
        $row["deleted_at"] !== null
    ) {
        $pdo->rollBack();
        sendResponse(
            false,
            "This message changed. Refresh before reviewing it again.",
            null,
            409,
        );
    }
    if ($action === "pin") {
        if (
            $row["receiver_id"] !== null ||
            !in_array($role, ["super", "store_manager"], true)
        ) {
            $pdo->rollBack();
            sendResponse(
                false,
                "Only managers can pin a team-channel message.",
                null,
                403,
            );
        }
        if (!is_bool($body["is_pinned"] ?? null)) {
            throw new InvalidArgumentException(
                "Pinned state must be true or false.",
            );
        }
        $pdo->prepare(
            "UPDATE admin_messages SET is_pinned=?,pinned_by=?,admin_version=admin_version+1 WHERE id=?",
        )->execute([
            $body["is_pinned"] ? 1 : 0,
            $body["is_pinned"] ? $actor : null,
            $id,
        ]);
    } else {
        if (
            (int) $row["sender_id"] !== $actor &&
            !($role === "super" && $row["receiver_id"] === null)
        ) {
            $pdo->rollBack();
            sendResponse(
                false,
                "You can remove your own messages; super administrators can moderate the team channel.",
                null,
                403,
            );
        }
        $pdo->prepare(
            "UPDATE admin_messages SET deleted_at=UTC_TIMESTAMP(),is_pinned=0,admin_version=admin_version+1 WHERE id=?",
        )->execute([$id]);
    }
    workflowAudit($pdo, $actor, "chat." . $action, "admin_message", $id, [
        "reason" => $reason,
        "previous_version" => (int) $row["admin_version"],
    ]);
    staffFinish(
        $pdo,
        $actor,
        $operation,
        ["message_id" => $id],
        "Reviewed message action saved.",
    );
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    if ($newFile && is_file($newFile)) {
        unlink($newFile);
    }
    if ($e instanceof InvalidArgumentException) {
        sendResponse(false, $e->getMessage(), ["retryable" => false], 400);
    }
    error_log("Staff conversation: " . $e->getMessage());
    sendResponse(
        false,
        "Unable to complete this chat action. Retry the same send if its outcome is uncertain.",
        null,
        500,
    );
}
