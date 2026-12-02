<?php
require_once __DIR__ . "/../app/db.php";
require_once __DIR__ . "/../app/security.php";
require_once __DIR__ . "/../app/coupon_rules.php";

header("Content-Type: application/json");

// Coupon targeting tables are installed by the database schema.
$method = $_SERVER["REQUEST_METHOD"];

// 1. Storefront Validation Endpoint (Public/User)
$action = validateString($_GET["action"] ?? "");

if ($method === "POST" && $action === "validate") {
    $data = json_decode(file_get_contents("php://input"), true);
    $code = validateString($data["code"] ?? "");
    try {
        $quote = quoteCheckoutCoupon($pdo, $code, $data["cartItems"] ?? []);
        sendResponse(true, "Coupon validated", $quote);
    } catch (InvalidArgumentException $error) {
        sendResponse(false, $error->getMessage(), null, 400);
    } catch (PDOException $error) {
        sendDatabaseError($error, "Unable to validate coupon code.");
    }
}

// 2. Admin Endpoints Below
try {
    $userId = authenticate($pdo);
    requireRole(["super", "store_manager", "marketing"], $pdo);
} catch (Exception $e) {
    sendResponse(false, "Unauthorized", null, 401);
}

if ($method === "GET") {
    // List all coupons with their product and category restrictions
    try {
        $stmt = $pdo->query("SELECT * FROM coupons ORDER BY created_at DESC");
        $coupons = $stmt->fetchAll(PDO::FETCH_ASSOC);

        // Enrich each coupon with its product and category restrictions
        foreach ($coupons as &$coupon) {
            // Get restricted products
            $prodStmt = $pdo->prepare("
                SELECT cp.product_id, p.name as product_name 
                FROM coupon_products cp
                JOIN products p ON cp.product_id = p.id
                WHERE cp.coupon_id = ?
            ");
            $prodStmt->execute([$coupon["id"]]);
            $coupon["products"] = $prodStmt->fetchAll(PDO::FETCH_ASSOC);

            // Get restricted categories
            $catStmt = $pdo->prepare(
                "SELECT category FROM coupon_categories WHERE coupon_id = ?",
            );
            $catStmt->execute([$coupon["id"]]);
            $coupon["categories"] = $catStmt->fetchAll(PDO::FETCH_COLUMN);
        }

        sendResponse(true, "Coupons fetched successfully", $coupons);
    } catch (PDOException $e) {
        sendDatabaseError($e, "Unable to retrieve coupons list.");
    }
} elseif ($method === "POST") {
    $data = json_decode(file_get_contents("php://input"), true);
    if (!is_array($data)) {
        sendResponse(false, "A JSON object is required.", null, 400);
    }
    try {
        $id = isset($data["id"])
            ? filter_var($data["id"], FILTER_VALIDATE_INT)
            : null;
        if (isset($data["id"]) && (!$id || $id < 1)) {
            throw new InvalidArgumentException("Invalid coupon ID.");
        }
        $code = strtoupper(
            trim(is_string($data["code"] ?? null) ? $data["code"] : ""),
        );
        if (!preg_match('/^[A-Z0-9_-]{3,40}$/D', $code)) {
            throw new InvalidArgumentException(
                "Use 3-40 letters, numbers, underscores or hyphens for the code.",
            );
        }
        $type = $data["discount_type"] ?? "";
        if (!in_array($type, ["percent", "fixed"], true)) {
            throw new InvalidArgumentException(
                "Choose a percentage or fixed amount.",
            );
        }
        $money = function ($value, $label) {
            if (
                !is_scalar($value) ||
                !preg_match('/^\d{1,8}(?:\.\d{1,2})?$/D', (string) $value)
            ) {
                throw new InvalidArgumentException(
                    $label .
                        " must be a nonnegative amount with at most two decimal places.",
                );
            }
            return (float) $value;
        };
        $value = $money($data["discount_value"] ?? "", "Discount");
        $minSpend = $money($data["min_spend"] ?? 0, "Minimum spend");
        if ($value <= 0 || ($type === "percent" && $value > 100)) {
            throw new InvalidArgumentException(
                "Discount must be positive; percentage discounts cannot exceed 100%.",
            );
        }
        $maxUses = $data["max_uses"] ?? null;
        if ($maxUses === "") {
            $maxUses = null;
        }
        if (
            $maxUses !== null &&
            (filter_var($maxUses, FILTER_VALIDATE_INT) === false ||
                (int) $maxUses < 1 ||
                (int) $maxUses > 100000000)
        ) {
            throw new InvalidArgumentException(
                "Usage limit must be a positive whole number.",
            );
        }
        $maxUses = $maxUses === null ? null : (int) $maxUses;
        $isActive = $data["is_active"] ?? 1;
        if (!in_array($isActive, [0, 1, "0", "1", true, false], true)) {
            throw new InvalidArgumentException(
                "Choose an active or disabled state.",
            );
        }
        $validUntil = $data["valid_until"] ?? null;
        if ($validUntil === "") {
            $validUntil = null;
        }
        if ($validUntil !== null) {
            if (!is_string($validUntil)) {
                throw new InvalidArgumentException(
                    "Expiry must be a UTC date and time.",
                );
            }
            $date = DateTimeImmutable::createFromFormat(
                "!Y-m-d H:i:s",
                $validUntil,
                new DateTimeZone("UTC"),
            );
            if (!$date || $date->format("Y-m-d H:i:s") !== $validUntil) {
                throw new InvalidArgumentException(
                    "Expiry must be a valid UTC date and time.",
                );
            }
        }
        $reason = trim(
            is_string($data["reason"] ?? null) ? $data["reason"] : "",
        );
        if (strlen($reason) < 8 || strlen($reason) > 500) {
            throw new InvalidArgumentException(
                "Record a reason of 8-500 characters.",
            );
        }
        $pdo->beginTransaction();
        $before = null;
        if ($id) {
            $stmt = $pdo->prepare(
                "SELECT * FROM coupons WHERE id=? FOR UPDATE",
            );
            $stmt->execute([$id]);
            $before = $stmt->fetch(PDO::FETCH_ASSOC);
            if (!$before) {
                $pdo->rollBack();
                sendResponse(false, "Coupon not found.", null, 404);
            }
            if (
                !isset($data["expected_version"]) ||
                filter_var($data["expected_version"], FILTER_VALIDATE_INT) ===
                    false ||
                (int) $data["expected_version"] !==
                    (int) $before["admin_version"]
            ) {
                $pdo->rollBack();
                sendResponse(
                    false,
                    "This coupon changed. Close the editor and refresh before saving.",
                    null,
                    409,
                );
            }
            if ($maxUses !== null && $maxUses < (int) $before["current_uses"]) {
                throw new InvalidArgumentException(
                    "Usage limit cannot be less than existing redemptions.",
                );
            }
            if (
                (int) $before["current_uses"] > 0 &&
                $code !== $before["code"]
            ) {
                throw new InvalidArgumentException(
                    "A redeemed coupon code cannot be renamed. Disable it and create a new code.",
                );
            }
        }
        if ($before) {
            $stmt = $pdo->prepare(
                "SELECT product_id FROM coupon_products WHERE coupon_id=?",
            );
            $stmt->execute([$id]);
            $before["product_ids"] = $stmt->fetchAll(PDO::FETCH_COLUMN);
            $stmt = $pdo->prepare(
                "SELECT category FROM coupon_categories WHERE coupon_id=?",
            );
            $stmt->execute([$id]);
            $before["categories"] = $stmt->fetchAll(PDO::FETCH_COLUMN);
        }
        $productIds = $data["product_ids"] ?? null;
        $categories = $data["categories"] ?? null;
        // Omitted targeting is preserved on edits; an explicit empty list removes that restriction.
        if ($productIds === null && $id) {
            $stmt = $pdo->prepare(
                "SELECT product_id FROM coupon_products WHERE coupon_id=?",
            );
            $stmt->execute([$id]);
            $productIds = $stmt->fetchAll(PDO::FETCH_COLUMN);
        }
        if ($categories === null && $id) {
            $stmt = $pdo->prepare(
                "SELECT category FROM coupon_categories WHERE coupon_id=?",
            );
            $stmt->execute([$id]);
            $categories = $stmt->fetchAll(PDO::FETCH_COLUMN);
        }
        $productIds = $productIds ?? [];
        $categories = $categories ?? [];
        if (
            !is_array($productIds) ||
            !array_is_list($productIds) ||
            count($productIds) > 100 ||
            !is_array($categories) ||
            !array_is_list($categories) ||
            count($categories) > 100
        ) {
            throw new InvalidArgumentException(
                "Use up to 100 product and category targets.",
            );
        }
        $ids = [];
        foreach ($productIds as $productId) {
            if (
                filter_var($productId, FILTER_VALIDATE_INT) === false ||
                (int) $productId < 1
            ) {
                throw new InvalidArgumentException("Invalid product target.");
            }
            $stmt = $pdo->prepare("SELECT id FROM products WHERE id=?");
            $stmt->execute([(int) $productId]);
            if (!$stmt->fetchColumn()) {
                throw new InvalidArgumentException(
                    "A product target no longer exists.",
                );
            }
            $ids[] = (int) $productId;
        }
        $cats = [];
        foreach ($categories as $category) {
            if (
                !is_string($category) ||
                strlen($category) > 100 ||
                trim($category) === ""
            ) {
                throw new InvalidArgumentException("Invalid category target.");
            }
            $stmt = $pdo->prepare("SELECT name FROM categories WHERE name=?");
            $stmt->execute([trim($category)]);
            $known = $stmt->fetchColumn();
            if (!$known) {
                throw new InvalidArgumentException(
                    "A category target no longer exists.",
                );
            }
            $cats[] = $known;
        }
        $ids = array_values(array_unique($ids));
        $cats = array_values(array_unique($cats));
        $scope = $data["scope"] ?? null;
        if (
            !in_array($scope, ["all", "selected"], true) ||
            ($scope === "selected" && !$ids && !$cats) ||
            ($scope === "all" && ($ids || $cats))
        ) {
            throw new InvalidArgumentException(
                "Choose all products or at least one specific product/category target.",
            );
        }
        if ($id) {
            $pdo->prepare(
                "UPDATE coupons SET code=?,discount_type=?,discount_value=?,min_spend=?,max_uses=?,valid_until=?,is_active=?,admin_version=admin_version+1 WHERE id=?",
            )->execute([
                $code,
                $type,
                $value,
                $minSpend,
                $maxUses,
                $validUntil,
                (int) $isActive,
                $id,
            ]);
            $pdo->prepare(
                "DELETE FROM coupon_products WHERE coupon_id=?",
            )->execute([$id]);
            $pdo->prepare(
                "DELETE FROM coupon_categories WHERE coupon_id=?",
            )->execute([$id]);
        } else {
            $pdo->prepare(
                "INSERT INTO coupons (code,discount_type,discount_value,min_spend,max_uses,valid_until,is_active) VALUES (?,?,?,?,?,?,?)",
            )->execute([
                $code,
                $type,
                $value,
                $minSpend,
                $maxUses,
                $validUntil,
                (int) $isActive,
            ]);
            $id = (int) $pdo->lastInsertId();
        }
        foreach ($ids as $productId) {
            $pdo->prepare(
                "INSERT INTO coupon_products (coupon_id,product_id) VALUES (?,?)",
            )->execute([$id, $productId]);
        }
        foreach ($cats as $category) {
            $pdo->prepare(
                "INSERT INTO coupon_categories (coupon_id,category) VALUES (?,?)",
            )->execute([$id, $category]);
        }
        $snapshot = [
            "code" => $code,
            "discount_type" => $type,
            "discount_value" => $value,
            "min_spend" => $minSpend,
            "max_uses" => $maxUses,
            "valid_until" => $validUntil,
            "is_active" => (int) $isActive,
            "product_ids" => $ids,
            "categories" => $cats,
        ];
        $pdo->prepare(
            "INSERT INTO coupon_change_audit (actor_id,coupon_id,reason,before_json,after_json) VALUES (?,?,?,?,?)",
        )->execute([
            $userId,
            $id,
            $reason,
            $before ? json_encode($before) : null,
            json_encode($snapshot),
        ]);
        $pdo->commit();
        sendResponse(true, "Coupon saved.", ["id" => $id]);
    } catch (InvalidArgumentException $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        sendResponse(false, $e->getMessage(), null, 400);
    } catch (PDOException $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        if ((string) $e->getCode() === "23000") {
            sendResponse(
                false,
                "This coupon code already exists. Refresh the list before retrying.",
                null,
                409,
            );
        }
        error_log("Coupon save failed: " . $e->getMessage());
        sendResponse(
            false,
            "Unable to save coupon details. Refresh the list before retrying.",
            null,
            500,
        );
    }
} elseif ($method === "DELETE") {
    sendResponse(
        false,
        "Disable this coupon to preserve redemption and order history.",
        null,
        409,
    );
} else {
    sendResponse(false, "Method not allowed.", null, 405);
}
