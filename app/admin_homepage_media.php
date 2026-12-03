<?php
require_once __DIR__ . "/homepage_media.php";
require_once __DIR__ . "/admin_review_pickup.php";
require_once __DIR__ . "/cache.php";
header("Content-Type: application/json");
header("Cache-Control: no-store");
$actor = requireRole(["super", "store_manager", "marketing"], $pdo);
$table = $mediaKind === "hero" ? "slider_images" : "partners";
$assetField = $mediaKind === "hero" ? "image_url" : "logo_url";
if ($_SERVER["REQUEST_METHOD"] === "GET") {
    $stmt = $pdo->prepare(
        "SELECT version FROM homepage_media_collections WHERE kind=?",
    );
    $stmt->execute([$mediaKind]);
    $version = $stmt->fetchColumn();
    if ($version === false) {
        sendResponse(false, "Homepage media migration is required.", null, 503);
    }
    $rows = array_map(
        "homepageDecodeLegacy",
        $pdo
            ->query("SELECT * FROM $table ORDER BY display_order,id")
            ->fetchAll(PDO::FETCH_ASSOC),
    );
    sendResponse(true, "Homepage media loaded.", [
        "items" => $rows,
        "version" => (int) $version,
    ]);
}
if ($_SERVER["REQUEST_METHOD"] !== "POST") {
    sendResponse(false, "Method not allowed.", null, 405);
}
if (!validateCSRFToken(getCSRFTokenFromRequest())) {
    sendResponse(false, "Invalid or expired CSRF token.", null, 403);
}
$createdAsset = null;
try {
    $raw = file_get_contents(
        "php://input",
        false,
        null,
        0,
        22 * 1024 * 1024 + 1,
    );
    if (strlen($raw) > 22 * 1024 * 1024) {
        sendResponse(
            false,
            "Media request exceeds the upload limit.",
            null,
            413,
        );
    }
    $body = json_decode($raw, true);
    if (
        !is_array($body) ||
        !in_array(
            $body["action"] ?? "",
            ["save", "visibility", "reorder"],
            true,
        )
    ) {
        throw new InvalidArgumentException(
            "Use reviewed save, visibility or ordering actions. Hard deletion and legacy upload actions are retired.",
        );
    }
    if (($body["reviewed"] ?? false) !== true) {
        throw new InvalidArgumentException("Review and confirm this change.");
    }
    $reason = workflowReason($body);
    $expected = adminWholeNumber(
        $body["expected_version"] ?? null,
        "Collection version",
    );
    $key = $body["operation_key"] ?? null;
    if (!is_string($key) || !preg_match('/^[a-zA-Z0-9-]{20,64}$/D', $key)) {
        throw new InvalidArgumentException(
            "A valid operation key is required.",
        );
    }
    $hash = hash("sha256", $mediaKind . "\0" . $raw);
    $pdo->beginTransaction();
    $stmt = $pdo->prepare(
        "SELECT version FROM homepage_media_collections WHERE kind=? FOR UPDATE",
    );
    $stmt->execute([$mediaKind]);
    $version = $stmt->fetchColumn();
    $stmt = $pdo->prepare(
        "SELECT actor_id,request_hash,result_json FROM homepage_media_operations WHERE operation_key=?",
    );
    $stmt->execute([$key]);
    $old = $stmt->fetch(PDO::FETCH_ASSOC);
    if ($old) {
        if (
            (int) $old["actor_id"] !== $actor ||
            !hash_equals($old["request_hash"], $hash)
        ) {
            throw new InvalidArgumentException(
                "This operation key has already been used. Reload before starting another change.",
            );
        }
        $pdo->commit();
        homepageInvalidate();
        sendResponse(
            true,
            "This reviewed change was already saved.",
            json_decode($old["result_json"], true),
        );
    }
    if ($version === false || (int) $version !== $expected) {
        $pdo->rollBack();
        sendResponse(
            false,
            "This media collection changed. Refresh and review the latest version before saving. Your draft has been retained.",
            null,
            409,
        );
    }
    $before = null;
    $id = null;
    if ($body["action"] === "reorder") {
        $ids = $body["ids"] ?? null;
        if (!is_array($ids) || !array_is_list($ids) || count($ids) > 200) {
            throw new InvalidArgumentException("Invalid display order.");
        }
        $ids = array_map(fn($id) => adminWholeNumber($id, "Media ID", 1), $ids);
        $before = array_map(
            "intval",
            $pdo
                ->query("SELECT id FROM $table ORDER BY display_order,id")
                ->fetchAll(PDO::FETCH_COLUMN),
        );
        $a = $ids;
        $b = $before;
        sort($a);
        sort($b);
        if ($a !== $b || count(array_unique($ids)) !== count($ids)) {
            throw new InvalidArgumentException(
                "Ordering must contain every media record exactly once.",
            );
        }
        $stmt = $pdo->prepare("UPDATE $table SET display_order=? WHERE id=?");
        foreach ($ids as $position => $item) {
            $stmt->execute([$position, $item]);
        }
        $after = $ids;
    } else {
        if (isset($body["id"])) {
            $id = adminWholeNumber($body["id"], "Media ID", 1);
            $stmt = $pdo->prepare("SELECT * FROM $table WHERE id=? FOR UPDATE");
            $stmt->execute([$id]);
            $before = $stmt->fetch(PDO::FETCH_ASSOC);
            if (!$before) {
                $pdo->rollBack();
                sendResponse(false, "Media record not found.", null, 404);
            }
        }
        if ($body["action"] === "visibility") {
            if (!$before || !is_bool($body["is_active"] ?? null)) {
                throw new InvalidArgumentException(
                    "Choose a record and publication state.",
                );
            }
            if ($body["is_active"]) {
                homepageMediaInput(
                    array_replace($before, ["is_active" => true]),
                    $mediaKind,
                );
            }
            $after = ["is_active" => $body["is_active"] ? 1 : 0];
        } else {
            $after = homepageMediaInput($body, $mediaKind);
            $after[$assetField] = homepageSaveAsset(
                $after[$assetField],
                $mediaKind,
                $createdAsset,
            );
        }
        if ($id) {
            $set = implode(
                ",",
                array_map(fn($k) => "$k=?", array_keys($after)),
            );
            $pdo->prepare("UPDATE $table SET $set WHERE id=?")->execute([
                ...array_values($after),
                $id,
            ]);
        } else {
            if (
                (int) $pdo
                    ->query("SELECT COUNT(*) FROM $table")
                    ->fetchColumn() >= 200
            ) {
                throw new InvalidArgumentException(
                    "This collection is limited to 200 records.",
                );
            }
            $after["display_order"] = (int) $pdo
                ->query("SELECT COALESCE(MAX(display_order),-1)+1 FROM $table")
                ->fetchColumn();
            $columns = implode(",", array_keys($after));
            $marks = implode(",", array_fill(0, count($after), "?"));
            $pdo->prepare(
                "INSERT INTO $table ($columns) VALUES ($marks)",
            )->execute(array_values($after));
            $id = (int) $pdo->lastInsertId();
        }
    }
    workflowAudit(
        $pdo,
        $actor,
        "homepage." . $mediaKind . "." . $body["action"],
        $table,
        $id ?? 0,
        ["reason" => $reason, "before" => $before, "after" => $after],
    );
    $pdo->prepare(
        "UPDATE homepage_media_collections SET version=version+1 WHERE kind=?",
    )->execute([$mediaKind]);
    $result = ["id" => $id, "version" => (int) $version + 1];
    $pdo->prepare(
        "INSERT INTO homepage_media_operations (operation_key,actor_id,request_hash,result_json) VALUES (?,?,?,?)",
    )->execute([$key, $actor, $hash, json_encode($result)]);
    $pdo->commit();
    $createdAsset = null;
    homepageInvalidate();
    sendResponse(true, "Reviewed homepage change saved.", $result);
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    if ($createdAsset !== null) {
        try {
            getStorage()->delete($createdAsset);
        } catch (Throwable $cleanup) {
            error_log("Homepage media cleanup: " . $cleanup->getMessage());
        }
    }
    if ($e instanceof InvalidArgumentException) {
        sendResponse(false, $e->getMessage(), null, 400);
    }
    error_log("Homepage media workflow: " . $e->getMessage());
    sendResponse(
        false,
        "Unable to save this media change. Reload the collection before retrying the same reviewed request.",
        null,
        500,
    );
}
