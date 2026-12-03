<?php
require __DIR__ . "/../app/cors_middleware.php";
require __DIR__ . "/../app/db.php";
require __DIR__ . "/../app/security.php";
header("Content-Type: application/json");
header("Cache-Control: no-store");
requireRole(["super", "store_manager", "marketing", "accountant"], $pdo);
if ($_SERVER["REQUEST_METHOD"] !== "GET") {
    sendResponse(
        false,
        "Saved carts are read-only. Use reviewed broadcasts for customer communications.",
        null,
        405,
    );
}
try {
    $state = $_GET["state"] ?? "inactive";
    if (!in_array($state, ["inactive", "active", "cleared"], true)) {
        sendResponse(false, "Invalid cart view.", null, 400);
    }
    $page = max(1, min(100000, (int) ($_GET["page"] ?? 1)));
    $q = substr(trim((string) ($_GET["q"] ?? "")), 0, 150);
    $cutoff = gmdate("Y-m-d H:i:s", time() - 7200);
    $where = "u.role='customer' AND u.status='Active'";
    $args = [];
    if ($state === "cleared") {
        $where .= " AND a.status='recovered'";
    } else {
        $where .=
            " AND a.status IN ('active','abandoned') AND CAST(a.cart_data AS CHAR) NOT IN ('[]','null') AND a.last_updated " .
            ($state === "inactive" ? "<" : ">=") .
            " ?";
        $args[] = $cutoff;
    }
    if ($q !== "") {
        $where .= " AND (u.name LIKE ? OR u.email LIKE ?)";
        $args[] = "%" . $q . "%";
        $args[] = "%" . $q . "%";
    }
    $from =
        " FROM abandoned_carts a JOIN users u ON u.id=a.user_id WHERE " .
        $where;
    $stmt = $pdo->prepare("SELECT COUNT(*)" . $from);
    $stmt->execute($args);
    $total = (int) $stmt->fetchColumn();
    $offset = ($page - 1) * 25;
    $stmt = $pdo->prepare(
        "SELECT a.id,a.user_id,a.cart_data,a.last_updated,u.name user_name,u.email user_email" .
            $from .
            " ORDER BY a.last_updated DESC,a.id DESC LIMIT 25 OFFSET $offset",
    );
    $stmt->execute($args);
    $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
    $product = $pdo->prepare(
        "SELECT id,name,price,discount_percent,sale_ends_at,status,stock_quantity,image_url FROM products WHERE id=?",
    );
    foreach ($rows as &$row) {
        $raw = json_decode($row["cart_data"], true);
        $row["items"] = [];
        $row["estimated_value"] = 0;
        $row["unavailable_lines"] = 0;
        foreach (is_array($raw) ? array_slice($raw, 0, 100) : [] as $line) {
            if (!is_array($line)) {
                continue;
            }
            $id = filter_var(
                $line["id"] ?? ($line["product_id"] ?? null),
                FILTER_VALIDATE_INT,
            );
            $qty = filter_var($line["quantity"] ?? null, FILTER_VALIDATE_INT);
            if (!$id || !$qty || $qty < 1 || $qty > 999) {
                continue;
            }
            $product->execute([$id]);
            $p = $product->fetch(PDO::FETCH_ASSOC);
            $available =
                $p &&
                $p["status"] === "active" &&
                (int) $p["stock_quantity"] > 0;
            $unit = $p ? (float) $p["price"] : 0;
            if (
                $p &&
                (float) $p["discount_percent"] > 0 &&
                (empty($p["sale_ends_at"]) ||
                    strtotime($p["sale_ends_at"] . " UTC") > time())
            ) {
                $unit = round(
                    $unit *
                        (1 -
                            min(100, max(0, (float) $p["discount_percent"])) /
                                100),
                    2,
                );
            }
            if (!$available) {
                $row["unavailable_lines"]++;
            }
            if ($available) {
                $row["estimated_value"] += round($unit * $qty, 2);
            }
            $row["items"][] = [
                "id" => $id,
                "name" => $p ? $p["name"] : "Unavailable product #" . $id,
                "quantity" => $qty,
                "unit_price" => $unit,
                "available" => (bool) $available,
                "physical_stock" => $p ? (int) $p["stock_quantity"] : 0,
                "image_url" => $p["image_url"] ?? "",
            ];
        }
        unset($row["cart_data"]);
        $row["estimated_value"] = round($row["estimated_value"], 2);
        $row["state"] = $state;
    }
    sendResponse(true, "Saved carts loaded.", [
        "items" => $rows,
        "total" => $total,
        "page" => $page,
        "page_size" => 25,
        "inactivity_hours" => 2,
        "as_of" => gmdate("c"),
        "definition" =>
            "Estimated current catalog value of available product lines before delivery, VAT, coupons, loyalty and checkout stock/reservation checks. Cleared carts do not prove a purchase or recovery.",
    ]);
} catch (Throwable $e) {
    error_log("Saved cart workspace: " . $e->getMessage());
    sendResponse(false, "Unable to load saved carts.", null, 500);
}
