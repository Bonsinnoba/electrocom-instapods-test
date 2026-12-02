<?php
require_once __DIR__ . "/../app/db.php";
require_once __DIR__ . "/../app/security.php";
require_once __DIR__ . "/../app/cms_content.php";
header("Content-Type: application/json");
$system = [
    "privacy-policy",
    "terms-of-service",
    "return-policy",
    "shipping-info",
];
$admin = false;
$actor = null;
$headers = function_exists("getallheaders") ? getallheaders() : [];
if (isset($headers["Authorization"]) || isset($headers["authorization"])) {
    $actor = authenticate($pdo, false);
    if ($actor) {
        $admin = in_array(
            getUserRole($actor, $pdo),
            ["super", "store_manager"],
            true,
        );
    }
}
$method = $_SERVER["REQUEST_METHOD"];
if ($method === "GET") {
    if ($admin) {
        if (isset($_GET["id"]) || isset($_GET["slug"])) {
            $stmt = $pdo->prepare(
                "SELECT * FROM cms_pages WHERE " .
                    (isset($_GET["id"]) ? "id" : "slug") .
                    "=?",
            );
            $stmt->execute([$_GET["id"] ?? $_GET["slug"]]);
            $page = $stmt->fetch(PDO::FETCH_ASSOC);
            if (!$page) {
                sendResponse(false, "Page not found.", null, 404);
            }
            $stmt = $pdo->prepare(
                "SELECT id,actor_id,action,reason,created_at,snapshot_json FROM cms_revisions WHERE page_id=? ORDER BY id DESC LIMIT 20",
            );
            $stmt->execute([$page["id"]]);
            $page["revisions"] = $stmt->fetchAll(PDO::FETCH_ASSOC);
            foreach ($page["revisions"] as &$revision) {
                $revision["can_restore"] = is_array(
                    json_decode($revision["snapshot_json"], true),
                );
                unset($revision["snapshot_json"]);
            }
            $page["protected"] = in_array($page["slug"], $system, true);
            sendResponse(true, "Page loaded.", $page);
        }
        $rows = $pdo
            ->query(
                "SELECT id,slug,title,is_published,updated_at,admin_version,draft_title,draft_slug FROM cms_pages ORDER BY title",
            )
            ->fetchAll(PDO::FETCH_ASSOC);
        foreach ($rows as &$page) {
            $page["protected"] = in_array($page["slug"], $system, true);
        }
        sendResponse(true, "Pages loaded.", $rows);
    }
    if (isset($_GET["slug"])) {
        $stmt = $pdo->prepare(
            "SELECT id,slug,title,content,is_published,updated_at FROM cms_pages WHERE slug=? AND is_published=1",
        );
        $stmt->execute([$_GET["slug"]]);
        $page = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$page) {
            sendResponse(false, "Page not found.", null, 404);
        }
        $page["content"] = cmsSafeHtml($page["content"] ?? "");
        sendResponse(true, "Page loaded.", $page);
    }
    sendResponse(
        true,
        "Published pages loaded.",
        $pdo
            ->query(
                "SELECT id,slug,title,is_published,updated_at FROM cms_pages WHERE is_published=1 ORDER BY title",
            )
            ->fetchAll(PDO::FETCH_ASSOC),
    );
}
$actor = requireRole(["super", "store_manager"], $pdo);
if ($method === "DELETE") {
    sendResponse(
        false,
        "Unpublish a custom page instead. Policy pages and revisions are retained.",
        null,
        409,
    );
}
if ($method !== "POST") {
    sendResponse(false, "Method not allowed.", null, 405);
}
$input = json_decode(file_get_contents("php://input"), true);
if (!is_array($input)) {
    sendResponse(false, "A JSON object is required.", null, 400);
}
try {
    $action = $input["action"] ?? "";
    if (
        !in_array(
            $action,
            ["save_draft", "publish", "unpublish", "restore_draft"],
            true,
        )
    ) {
        throw new InvalidArgumentException("Choose a supported page workflow.");
    }
    $reason = is_string($input["reason"] ?? null) ? trim($input["reason"]) : "";
    if (strlen($reason) < 8 || strlen($reason) > 500) {
        throw new InvalidArgumentException(
            "Record a reason of 8-500 characters.",
        );
    }
    $id = $input["id"] ?? null;
    $pdo->beginTransaction();
    $page = null;
    if ($id) {
        $stmt = $pdo->prepare("SELECT * FROM cms_pages WHERE id=? FOR UPDATE");
        $stmt->execute([$id]);
        $page = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$page) {
            $pdo->rollBack();
            sendResponse(false, "Page not found.", null, 404);
        }
        if (
            !isset($input["expected_version"]) ||
            filter_var($input["expected_version"], FILTER_VALIDATE_INT) ===
                false ||
            (int) $input["expected_version"] !== (int) $page["admin_version"]
        ) {
            $pdo->rollBack();
            sendResponse(
                false,
                "This page changed. Refresh before applying your draft.",
                null,
                409,
            );
        }
    }
    $before = $page;
    $protected = $page && in_array($page["slug"], $system, true);
    if ($action === "save_draft") {
        $title = is_string($input["title"] ?? null)
            ? trim($input["title"])
            : "";
        $slug = is_string($input["slug"] ?? null) ? trim($input["slug"]) : "";
        $content = $input["content"] ?? "";
        if (
            $title === "" ||
            mb_strlen($title) > 200 ||
            !preg_match('/^[a-z0-9]+(?:-[a-z0-9]+)*$/D', $slug) ||
            strlen($slug) > 100 ||
            !is_string($content) ||
            strlen($content) > 200000
        ) {
            throw new InvalidArgumentException(
                "Use a title up to 200 characters, a lowercase hyphenated slug and content up to 200 KB.",
            );
        }
        if (
            (!$page || $page["slug"] !== $slug) &&
            in_array($slug, $system, true)
        ) {
            throw new InvalidArgumentException(
                "That policy-page URL is reserved.",
            );
        }
        if (
            $page &&
            ($protected || (int) $page["is_published"] === 1) &&
            $slug !== $page["slug"]
        ) {
            throw new InvalidArgumentException(
                "A published or policy-page URL cannot be renamed.",
            );
        }
        $content = cmsSafeHtml($content);
        if (!$page) {
            $pdo->prepare(
                "INSERT INTO cms_pages (slug,title,content,is_published,draft_slug,draft_title,draft_content) VALUES (?,?,?,0,?,?,?)",
            )->execute([$slug, $title, "", $slug, $title, $content]);
            $id = (int) $pdo->lastInsertId();
        } else {
            $pdo->prepare(
                "UPDATE cms_pages SET draft_title=?,draft_slug=?,draft_content=?,admin_version=admin_version+1,updated_at=? WHERE id=?",
            )->execute([$title, $slug, $content, gmdate("Y-m-d H:i:s"), $id]);
        }
    } else {
        if (!$page) {
            throw new InvalidArgumentException("Save a draft first.");
        }
        if ($action === "publish") {
            if (
                ($input["reviewed"] ?? false) !== true ||
                $page["draft_title"] === null ||
                trim(strip_tags($page["draft_content"] ?? "")) === ""
            ) {
                throw new InvalidArgumentException(
                    "Review a nonempty saved draft before publishing.",
                );
            }
            $pdo->prepare(
                "UPDATE cms_pages SET title=draft_title,slug=draft_slug,content=draft_content,is_published=1,draft_title=NULL,draft_slug=NULL,draft_content=NULL,admin_version=admin_version+1,updated_at=? WHERE id=?",
            )->execute([gmdate("Y-m-d H:i:s"), $id]);
        } elseif ($action === "unpublish") {
            if ($protected) {
                throw new InvalidArgumentException(
                    "Required policy pages cannot be unpublished.",
                );
            }
            if (($input["reviewed"] ?? false) !== true) {
                throw new InvalidArgumentException(
                    "Review the impact before unpublishing.",
                );
            }
            $pdo->prepare(
                "UPDATE cms_pages SET is_published=0,admin_version=admin_version+1,updated_at=? WHERE id=?",
            )->execute([gmdate("Y-m-d H:i:s"), $id]);
        } else {
            $stmt = $pdo->prepare(
                "SELECT snapshot_json FROM cms_revisions WHERE id=? AND page_id=?",
            );
            $stmt->execute([$input["revision_id"] ?? 0, $id]);
            $snapshot = $stmt->fetchColumn();
            if (!$snapshot) {
                throw new InvalidArgumentException(
                    "Revision not found for this page.",
                );
            }
            $old = json_decode($snapshot, true);
            if (!$old) {
                throw new InvalidArgumentException(
                    "This revision contains no prior page content.",
                );
            }
            $pdo->prepare(
                "UPDATE cms_pages SET draft_title=?,draft_slug=?,draft_content=?,admin_version=admin_version+1,updated_at=? WHERE id=?",
            )->execute([
                $old["draft_title"] ?? $old["title"],
                $page["slug"],
                cmsSafeHtml($old["draft_content"] ?? ($old["content"] ?? "")),
                gmdate("Y-m-d H:i:s"),
                $id,
            ]);
        }
    }
    $pdo->prepare(
        "INSERT INTO cms_revisions (page_id,actor_id,action,reason,snapshot_json) VALUES (?,?,?,?,?)",
    )->execute([$id, $actor, $action, $reason, json_encode($before)]);
    $pdo->commit();
    sendResponse(true, "Page workflow recorded.", ["id" => $id]);
} catch (InvalidArgumentException $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    sendResponse(false, $e->getMessage(), null, 400);
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log("CMS workflow failed: " . $e->getMessage());
    sendResponse(
        false,
        (string) $e->getCode() === "23000"
            ? "That page URL is already in use."
            : "Unable to save this page. Refresh before retrying.",
        null,
        (string) $e->getCode() === "23000" ? 409 : 500,
    );
}
