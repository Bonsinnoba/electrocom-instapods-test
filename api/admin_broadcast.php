<?php
require __DIR__ . "/../app/cors_middleware.php";
require __DIR__ . "/../app/db.php";
require __DIR__ . "/../app/security.php";
require __DIR__ . "/../app/admin_broadcast_workflow.php";
header("Content-Type: application/json");
header("Cache-Control: no-store");
$actor = requireRole(["super", "store_manager", "marketing"], $pdo);
$role = getUserRole($actor, $pdo);
if ($_SERVER["REQUEST_METHOD"] === "GET") {
    $stmt = $pdo->prepare(
        "SELECT id,payload_json,summary_json,status,expires_at,queued_at,created_at FROM broadcast_reviews WHERE actor_id=? ORDER BY created_at DESC LIMIT 30",
    );
    $stmt->execute([$actor]);
    $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
    foreach ($rows as &$row) {
        $row["payload"] = json_decode($row["payload_json"], true);
        $row["summary"] = json_decode($row["summary_json"], true);
        $row["delivery_state"] =
            $row["status"] === "queued"
                ? broadcastDeliveryState($row["summary"])
                : "preview";
        unset($row["payload_json"], $row["summary_json"]);
    }
    sendResponse(true, "Broadcast workspace loaded.", [
        "roles" =>
            $role === "super"
                ? [
                    "customer",
                    "store_manager",
                    "marketing",
                    "accountant",
                    "picker",
                    "super",
                ]
                : ["customer"],
        "history" => $rows,
        "channels" => broadcastChannels(),
    ]);
}
if ($_SERVER["REQUEST_METHOD"] !== "POST") {
    sendResponse(false, "Method not allowed.", null, 405);
}
$body = json_decode(file_get_contents("php://input"), true);
if (!is_array($body)) {
    sendResponse(false, "A JSON object is required.", null, 400);
}
try {
    if (($body["action"] ?? "") === "preview") {
        $payload = broadcastPayload($body, $role);
        $audience = broadcastAudience($pdo, $payload);
        if (!$audience["summary"]["eligible_users"]) {
            throw new InvalidArgumentException(
                "No active accounts have eligible selected channels and notification preferences.",
            );
        }
        $id = bin2hex(random_bytes(32));
        $expires = gmdate("Y-m-d H:i:s", time() + 900);
        $pdo->prepare(
            "INSERT INTO broadcast_reviews (id,actor_id,payload_json,audience_hash,summary_json,expires_at) VALUES (?,?,?,?,?,?)",
        )->execute([
            $id,
            $actor,
            json_encode($payload),
            $audience["hash"],
            json_encode($audience["summary"]),
            $expires,
        ]);
        sendResponse(true, "Review this audience before queueing.", [
            "id" => $id,
            "payload" => $payload,
            "summary" => $audience["summary"],
            "expires_at" => $expires,
            "status" => "preview",
        ]);
    }
    if (
        ($body["action"] ?? "") !== "queue" ||
        !is_string($body["id"] ?? null) ||
        ($body["reviewed"] ?? false) !== true
    ) {
        throw new InvalidArgumentException("A reviewed preview is required.");
    }
    $pdo->beginTransaction();
    $stmt = $pdo->prepare(
        "SELECT * FROM broadcast_reviews WHERE id=? AND actor_id=? FOR UPDATE",
    );
    $stmt->execute([$body["id"], $actor]);
    $review = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$review) {
        $pdo->rollBack();
        sendResponse(false, "Preview not found.", null, 404);
    }
    $payload = json_decode($review["payload_json"], true);
    if ($review["status"] === "queued") {
        $pdo->commit();
        sendResponse(true, "This broadcast was already queued.", [
            "id" => $review["id"],
            "status" => "queued",
            "delivery_state" => broadcastDeliveryState(
                json_decode($review["summary_json"], true),
            ),
            "summary" => json_decode($review["summary_json"], true),
        ]);
    }
    broadcastPayload($payload, $role);
    if (strtotime($review["expires_at"] . " UTC") <= time()) {
        $pdo->rollBack();
        sendResponse(
            false,
            "Preview expired. Review a fresh audience.",
            null,
            409,
        );
    }
    $audience = broadcastAudience($pdo, $payload, true);
    if (!hash_equals($review["audience_hash"], $audience["hash"])) {
        $pdo->rollBack();
        sendResponse(
            false,
            "Audience or notification preferences changed. Generate a new preview.",
            null,
            409,
        );
    }
    foreach ($audience["targets"] as $target) {
        foreach ($target["routes"] as $channel => $recipient) {
            if ($channel === "in_app") {
                $pdo->prepare(
                    "INSERT INTO notifications (user_id,title,message,type,audience,recipient_role) VALUES (?,?,?,'promo',?,?)",
                )->execute([
                    $target["id"],
                    $payload["title"],
                    $payload["message"],
                    $target["role"] === "customer" ? "customer" : "staff",
                    $target["role"] === "customer" ? null : $target["role"],
                ]);
            } else {
                $text =
                    $channel === "email"
                        ? nl2br(
                            htmlspecialchars(
                                $payload["message"],
                                ENT_QUOTES | ENT_SUBSTITUTE,
                                "UTF-8",
                            ),
                        )
                        : $payload["message"];
                $tags = [
                    "broadcast" => true,
                    "campaign_id" => $review["id"],
                    "audience_role" => $target["role"],
                    "user_id" => $target["id"],
                    "channel" => $channel,
                ];
                $pdo->prepare(
                    "INSERT INTO notification_queue (type,recipient,subject,message,payload) VALUES (?,?,?,?,?)",
                )->execute([
                    $channel,
                    $recipient,
                    $payload["title"],
                    $text,
                    json_encode($tags),
                ]);
            }
        }
    }
    $pdo->prepare(
        "UPDATE broadcast_reviews SET status='queued',queued_at=? WHERE id=?",
    )->execute([gmdate("Y-m-d H:i:s"), $review["id"]]);
    $pdo->commit();
    sendResponse(
        true,
        broadcastDeliveryState($audience["summary"]) === "in_app_available"
            ? "In-app notices are available in eligible accounts. No delivery worker is needed."
            : "Any selected in-app notices are available; email/SMS jobs are queued for the worker.",
        [
            "id" => $review["id"],
            "status" => "queued",
            "delivery_state" => broadcastDeliveryState($audience["summary"]),
            "summary" => $audience["summary"],
        ],
    );
} catch (InvalidArgumentException $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    sendResponse(false, $e->getMessage(), null, 400);
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log("Broadcast workflow failed: " . $e->getMessage());
    sendResponse(
        false,
        "Unable to complete the broadcast action. Refresh history before retrying the same preview.",
        null,
        500,
    );
}
