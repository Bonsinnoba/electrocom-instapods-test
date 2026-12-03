<?php
require __DIR__ . "/../app/cors_middleware.php";
require __DIR__ . "/../app/db.php";
require __DIR__ . "/../app/security.php";
header("Content-Type: application/json");
header("Cache-Control: no-store");
requireRole(["super", "store_manager", "accountant"], $pdo);
if ($_SERVER["REQUEST_METHOD"] !== "GET") {
    sendResponse(false, "Reports are read-only.", null, 405);
}
try {
    $start = $_GET["start"] ?? gmdate("Y-m-d", time() - 29 * 86400);
    $end = $_GET["end"] ?? gmdate("Y-m-d");
    foreach ([$start, $end] as $date) {
        if (
            !is_string($date) ||
            !preg_match('/^\d{4}-\d{2}-\d{2}$/D', $date) ||
            !($d = DateTimeImmutable::createFromFormat(
                "!Y-m-d",
                $date,
                new DateTimeZone("UTC"),
            )) ||
            $d->format("Y-m-d") !== $date
        ) {
            throw new InvalidArgumentException("Use valid UTC dates.");
        }
    }
    $a = new DateTimeImmutable($start . " 00:00:00", new DateTimeZone("UTC"));
    $b = new DateTimeImmutable($end . " 00:00:00", new DateTimeZone("UTC"));
    if ($a > $b || $a->diff($b)->days > 365) {
        throw new InvalidArgumentException(
            "Choose an ordered range of at most 366 days.",
        );
    }
    $from = $a->format("Y-m-d H:i:s");
    $until = $b->modify("+1 day")->format("Y-m-d H:i:s");
    $kind = $_GET["kind"] ?? "sales";
    if (!in_array($kind, ["sales", "refunds", "daily", "activity"], true)) {
        throw new InvalidArgumentException("Invalid report.");
    }
    $page = max(1, min(100000, (int) ($_GET["page"] ?? 1)));
    $offset = ($page - 1) * 100;
    $columns = $pdo
        ->query("SHOW COLUMNS FROM orders")
        ->fetchAll(PDO::FETCH_COLUMN);
    $type = in_array("order_type", $columns, true)
        ? "COALESCE(o.order_type,'online')"
        : "'online'";
    $confirmed = "o.status IN ('processing','shipped','delivered','completed')";
    $orderWhere = "$confirmed AND o.created_at>=? AND o.created_at<?";
    $stmt = $pdo->prepare(
        "SELECT COUNT(*) order_count,COALESCE(SUM(o.total_amount),0) gross_total,COALESCE(SUM(CASE WHEN $type='pos' THEN o.total_amount ELSE 0 END),0) pos_total FROM orders o WHERE $orderWhere",
    );
    $stmt->execute([$from, $until]);
    $summary = $stmt->fetch(PDO::FETCH_ASSOC);
    $refundDate = "COALESCE(r.processed_at,r.created_at)";
    $stmt = $pdo->prepare(
        "SELECT COUNT(*) refund_count,COALESCE(SUM(r.amount),0) processed_refunds FROM refunds r WHERE r.status='processed' AND $refundDate>=? AND $refundDate<?",
    );
    $stmt->execute([$from, $until]);
    $summary = array_merge($summary, $stmt->fetch(PDO::FETCH_ASSOC));
    foreach (["gross_total", "pos_total", "processed_refunds"] as $key) {
        $summary[$key] = round((float) $summary[$key], 2);
    }
    foreach (["order_count", "refund_count"] as $key) {
        $summary[$key] = (int) $summary[$key];
    }
    $summary["order_totals_less_refunds"] = round(
        $summary["gross_total"] - $summary["processed_refunds"],
        2,
    );
    $stmt = $pdo->prepare(
        "SELECT DATE(o.created_at) day,COUNT(*) count,COALESCE(SUM(o.total_amount),0) total FROM orders o WHERE $orderWhere GROUP BY DATE(o.created_at)",
    );
    $stmt->execute([$from, $until]);
    $sales = $stmt->fetchAll(PDO::FETCH_ASSOC);
    $stmt = $pdo->prepare(
        "SELECT DATE($refundDate) day,COALESCE(SUM(r.amount),0) total FROM refunds r WHERE r.status='processed' AND $refundDate>=? AND $refundDate<? GROUP BY DATE($refundDate)",
    );
    $stmt->execute([$from, $until]);
    $refunds = $stmt->fetchAll(PDO::FETCH_ASSOC);
    $series = [];
    for ($date = $a; $date <= $b; $date = $date->modify("+1 day")) {
        $series[$date->format("Y-m-d")] = [
            "day" => $date->format("Y-m-d"),
            "confirmed_orders" => 0,
            "order_total" => 0,
            "refund_outflow" => 0,
        ];
    }
    foreach ($sales as $row) {
        $series[$row["day"]]["confirmed_orders"] = (int) $row["count"];
        $series[$row["day"]]["order_total"] = round((float) $row["total"], 2);
    }
    foreach ($refunds as $row) {
        $series[$row["day"]]["refund_outflow"] = round(
            (float) $row["total"],
            2,
        );
    }
    $series = array_values($series);
    if ($kind === "daily") {
        $total = count($series);
        $rows = array_slice($series, $offset, 100);
    } elseif ($kind === "activity") {
        $stmt = $pdo->prepare(
            "SELECT COUNT(*) FROM admin_audit_logs WHERE created_at>=? AND created_at<?",
        );
        $stmt->execute([$from, $until]);
        $total = (int) $stmt->fetchColumn();
        $stmt = $pdo->prepare(
            "SELECT a.id,a.created_at,u.name actor_name,a.actor_role,a.action,a.entity_type,a.entity_id FROM admin_audit_logs a LEFT JOIN users u ON u.id=a.actor_user_id WHERE a.created_at>=? AND a.created_at<? ORDER BY a.created_at DESC,a.id DESC LIMIT 100 OFFSET " .
                $offset,
        );
        $stmt->execute([$from, $until]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
    } elseif ($kind === "sales") {
        $stmt = $pdo->prepare(
            "SELECT COUNT(*) FROM orders o WHERE $orderWhere",
        );
        $stmt->execute([$from, $until]);
        $total = (int) $stmt->fetchColumn();
        $stmt = $pdo->prepare(
            "SELECT o.id,o.order_number,o.created_at,o.status,o.total_amount,o.payment_method,$type channel,COALESCE(u.name,'Walk-in / removed account') customer_name FROM orders o LEFT JOIN users u ON u.id=o.user_id WHERE $orderWhere ORDER BY o.created_at DESC,o.id DESC LIMIT 100 OFFSET $offset",
        );
        $stmt->execute([$from, $until]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
    } else {
        $stmt = $pdo->prepare(
            "SELECT COUNT(*) FROM refunds r WHERE r.created_at>=? AND r.created_at<?",
        );
        $stmt->execute([$from, $until]);
        $total = (int) $stmt->fetchColumn();
        $stmt = $pdo->prepare(
            "SELECT r.id,r.order_id,r.created_at,r.processed_at,r.amount,r.status,r.method FROM refunds r WHERE r.created_at>=? AND r.created_at<? ORDER BY r.created_at DESC,r.id DESC LIMIT 100 OFFSET $offset",
        );
        $stmt->execute([$from, $until]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
    }
    sendResponse(true, "Report snapshot loaded.", [
        "start" => $start,
        "end" => $end,
        "kind" => $kind,
        "as_of" => gmdate("c"),
        "summary" => $summary,
        "series" => $series,
        "items" => $rows,
        "total" => $total,
        "page" => $page,
        "page_size" => 100,
        "definition" =>
            "Confirmed order totals use processing/shipped/delivered/completed order states and order creation dates. Totals include order-level tax/delivery/discounts. Processed refund outflows use processed_at, falling back to created_at for legacy records; they may belong to older orders. Refund detail rows use refund creation dates and include pending/failed requests. This is an operational reconciliation view, not profit, bank settlement or an audited ledger.",
    ]);
} catch (InvalidArgumentException $e) {
    sendResponse(false, $e->getMessage(), null, 400);
} catch (Throwable $e) {
    error_log("Financial reports: " . $e->getMessage());
    sendResponse(false, "Unable to load this report.", null, 500);
}
