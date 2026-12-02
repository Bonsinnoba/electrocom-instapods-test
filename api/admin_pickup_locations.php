<?php
require __DIR__ . "/../app/cors_middleware.php";
require __DIR__ . "/../app/db.php";
require __DIR__ . "/../app/security.php";
require __DIR__ . "/../app/admin_review_pickup.php";
header("Content-Type: application/json");
header("Cache-Control: no-store");
$actor = requireRole(["super"], $pdo);
if ($_SERVER["REQUEST_METHOD"] === "GET") {
    $rows = $pdo
        ->query(
            "SELECT p.*,(SELECT COUNT(*) FROM orders o WHERE o.pickup_location_id=p.id) order_count,(SELECT COUNT(*) FROM reservations r WHERE r.pickup_location_id=p.id) reservation_count FROM pickup_locations p ORDER BY is_active DESC,name,id",
        )
        ->fetchAll(PDO::FETCH_ASSOC);
    sendResponse(true, "Pickup locations loaded.", $rows);
}
if ($_SERVER["REQUEST_METHOD"] !== "POST") {
    sendResponse(false, "Method not allowed.", null, 405);
}
try {
    $body = json_decode(file_get_contents("php://input"), true);
    if (
        !is_array($body) ||
        !in_array($body["action"] ?? "", ["create", "update"], true)
    ) {
        throw new InvalidArgumentException(
            "Create or update a location. Deactivate locations instead of deleting them.",
        );
    }
    if (($body["reviewed"] ?? false) !== true) {
        throw new InvalidArgumentException(
            "Review and confirm this action before saving.",
        );
    }
    $data = pickupInput($body);
    $reason = workflowReason($body);
    $before = null;
    $pdo->beginTransaction();
    if ($body["action"] === "update") {
        $id = adminWholeNumber($body["id"] ?? null, "Location", 1);
        $stmt = $pdo->prepare(
            "SELECT * FROM pickup_locations WHERE id=? FOR UPDATE",
        );
        $stmt->execute([$id]);
        $before = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$before) {
            $pdo->rollBack();
            sendResponse(false, "Location not found.", null, 404);
        }
        $version = adminWholeNumber(
            $body["expected_version"] ?? null,
            "Version",
        );
        if ((int) $before["admin_version"] !== $version) {
            $pdo->rollBack();
            sendResponse(
                false,
                "This location changed. Reload before saving.",
                null,
                409,
            );
        }
        $used = $pdo->prepare(
            "SELECT (SELECT COUNT(*) FROM orders WHERE pickup_location_id=?) + (SELECT COUNT(*) FROM reservations WHERE pickup_location_id=?)",
        );
        $used->execute([$id, $id]);
        if ((int) $used->fetchColumn() > 0) {
            foreach (
                [
                    "name",
                    "address",
                    "city",
                    "latitude",
                    "longitude",
                    "pickup_deadline_days",
                ]
                as $key
            ) {
                $same = in_array($key, ["latitude", "longitude"], true)
                    ? ($before[$key] === null && $data[$key] === null) ||
                        ($before[$key] !== null &&
                            $data[$key] !== null &&
                            (float) $before[$key] === (float) $data[$key])
                    : (string) ($before[$key] ?? "") === (string) $data[$key];
                if (!$same) {
                    throw new InvalidArgumentException(
                        "This collection point has order or reservation history. Create a new location to change its address, identity, map coordinates or collection deadline.",
                    );
                }
            }
        }
        $set = implode(",", array_map(fn($k) => "$k=?", array_keys($data)));
        $pdo->prepare(
            "UPDATE pickup_locations SET $set,admin_version=admin_version+1 WHERE id=?",
        )->execute([...array_values($data), $id]);
    } else {
        $key = $body["creation_key"] ?? null;
        if (!is_string($key) || !preg_match('/^[a-zA-Z0-9-]{20,64}$/D', $key)) {
            throw new InvalidArgumentException(
                "A creation request key is required.",
            );
        }
        $hash = hash("sha256", json_encode($data));
        $stmt = $pdo->prepare(
            "SELECT id,creation_hash FROM pickup_locations WHERE creation_key=? FOR UPDATE",
        );
        $stmt->execute([$key]);
        $existing = $stmt->fetch(PDO::FETCH_ASSOC);
        if ($existing) {
            if (!hash_equals($existing["creation_hash"], $hash)) {
                throw new InvalidArgumentException(
                    "This creation request was already used. Refresh the location list before starting another.",
                );
            }
            $pdo->commit();
            sendResponse(
                true,
                "Location already created; no duplicate was added.",
                ["id" => (int) $existing["id"]],
            );
        }
        $data["creation_key"] = $key;
        $data["creation_hash"] = $hash;
        $keys = implode(",", array_keys($data));
        $marks = implode(",", array_fill(0, count($data), "?"));
        $pdo->prepare(
            "INSERT INTO pickup_locations ($keys) VALUES ($marks)",
        )->execute(array_values($data));
        $id = (int) $pdo->lastInsertId();
    }
    workflowAudit(
        $pdo,
        $actor,
        "pickup." . $body["action"],
        "pickup_location",
        $id,
        ["reason" => $reason, "before" => $before, "after" => $data],
    );
    $pdo->commit();
    sendResponse(true, "Pickup location saved.", ["id" => $id]);
} catch (InvalidArgumentException $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    sendResponse(false, $e->getMessage(), null, 400);
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log("Pickup editing: " . $e->getMessage());
    sendResponse(false, "Unable to save the pickup location.", null, 500);
}
