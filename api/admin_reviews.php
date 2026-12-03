<?php
require __DIR__ . "/../app/cors_middleware.php";
require __DIR__ . "/../app/db.php";
require __DIR__ . "/../app/security.php";
require __DIR__ . "/../app/admin_review_pickup.php";
require_once __DIR__.'/../app/review_images.php';
header("Content-Type: application/json");
header("Cache-Control: no-store");
$actor = requireRole(["super", "store_manager", "accountant"], $pdo);
if ($_SERVER["REQUEST_METHOD"] === "GET") {
    $q = trim((string) ($_GET["q"] ?? ""));
    $page = max(1, min(100000, (int) ($_GET["page"] ?? 1)));
    $filter = $_GET["visibility"] ?? "all";
    $where = " WHERE 1=1";
    $args = [];
    if ($q !== "") {
        $where .= " AND (u.name LIKE ? OR p.name LIKE ? OR r.comment LIKE ?)";
        $args = array_fill(0, 3, "%" . substr($q, 0, 200) . "%");
    }
    if (in_array($filter, ["visible", "hidden"], true)) {
        $where .= " AND r.is_hidden=?";
        $args[] = $filter === "hidden" ? 1 : 0;
    }
    $from =
        " FROM product_reviews r JOIN users u ON u.id=r.user_id JOIN products p ON p.id=r.product_id";
    $stmt = $pdo->prepare("SELECT COUNT(*)" . $from . $where);
    $stmt->execute($args);
    $total = (int) $stmt->fetchColumn();
    $offset = ($page - 1) * 25;
    $stmt = $pdo->prepare(
        "SELECT r.id,r.product_id,r.rating,r.comment,r.created_at,r.is_hidden,u.name user_name,p.name product_name" .
            $from .
            $where .
            " ORDER BY r.created_at DESC,r.id DESC LIMIT 25 OFFSET $offset",
    );
    $stmt->execute($args);
    $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
    foreach ($rows as &$row) {
        $row["images"]=reviewImages($pdo,(int)$row["id"]);
        $row["version"] = reviewVersion($row);
    }
    sendResponse(true, "Reviews loaded.", [
        "items" => $rows,
        "total" => $total,
        "page" => $page,
    ]);
}
if ($_SERVER["REQUEST_METHOD"] !== "POST") {
    sendResponse(false, "Method not allowed.", null, 405);
}
requireRole(["super", "store_manager"], $pdo);
try {
    $body = json_decode(file_get_contents("php://input"), true);
    if (
        !is_array($body) ||
        !in_array($body["action"] ?? "", ["hide", "restore"], true)
    ) {
        throw new InvalidArgumentException(
            "Use hide or restore; review deletion is retired.",
        );
    }
    if (($body["reviewed"] ?? false) !== true) {
        throw new InvalidArgumentException(
            "Review and confirm this action before saving.",
        );
    }
    $reason = workflowReason($body);
    $id = adminWholeNumber($body["id"] ?? null, "Review", 1);
    $stmt = $pdo->prepare("SELECT product_id FROM product_reviews WHERE id=?");
    $stmt->execute([$id]);
    $product = $stmt->fetchColumn();
    if (!$product) {
        sendResponse(false, "Review not found.", null, 404);
    }
    $pdo->beginTransaction();
    $pdo->prepare("SELECT id FROM products WHERE id=? FOR UPDATE")->execute([
        $product,
    ]);
    $stmt = $pdo->prepare(
        "SELECT * FROM product_reviews WHERE id=? FOR UPDATE",
    );
    $stmt->execute([$id]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    if($row)$row["images"]=reviewImages($pdo,(int)$row["id"]);
    if (
        !$row ||
        !is_string($body["expected_version"] ?? null) ||
        !hash_equals(reviewVersion($row), $body["expected_version"])
    ) {
        $pdo->rollBack();
        sendResponse(
            false,
            "This review changed. Reload before moderating.",
            null,
            409,
        );
    }
    $hidden = $body["action"] === "hide" ? 1 : 0;
    $pdo->prepare("UPDATE product_reviews SET is_hidden=? WHERE id=?")->execute(
        [$hidden, $id],
    );
    $stmt = $pdo->prepare(
        "SELECT AVG(rating) FROM product_reviews WHERE product_id=? AND is_hidden=0",
    );
    $stmt->execute([$product]);
    $average = round((float) $stmt->fetchColumn(), 1);
    $pdo->prepare("UPDATE products SET rating=? WHERE id=?")->execute([
        $average,
        $product,
    ]);
    workflowAudit(
        $pdo,
        $actor,
        "review." . $body["action"],
        "product_review",
        $id,
        [
            "reason" => $reason,
            "from" => (int) $row["is_hidden"],
            "to" => $hidden,
        ],
    );
    $pdo->commit();
    sendResponse(
        true,
        $hidden
            ? "Review hidden; public rating recalculated."
            : "Review restored; public rating recalculated.",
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
    error_log("Review moderation: " . $e->getMessage());
    sendResponse(false, "Unable to moderate this review.", null, 500);
}
