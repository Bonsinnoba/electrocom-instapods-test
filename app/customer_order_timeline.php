<?php
function customerOrderTimeline(PDO $pdo, array $order): array
{
    $id = (int) $order["id"];
    $st = $pdo->prepare("SELECT * FROM picking_orders WHERE order_id=?");
    $st->execute([$id]);
    $p = $st->fetch(PDO::FETCH_ASSOC);
    $st = $pdo->prepare(
        "SELECT status_key,created_at FROM order_status_logs WHERE order_id=? ORDER BY id",
    );
    $st->execute([$id]);
    return customerOrderTimelineFromState($order, $p ?: null, $st->fetchAll(PDO::FETCH_ASSOC));
}

/** Shared customer-facing progress for staff and customer views, with batch-loaded state. */
function customerOrderTimelineFromState(array $order, ?array $p, array $events): array
{
    $times = [];
    foreach ($events as $event) {
        if (!isset($times[$event["status_key"]])) {
            $times[$event["status_key"]] = $event["created_at"];
        }
    }
    $pickup = ($order["delivery_method"] ?? "pickup") === "pickup";
    $definitions = [
        [
            "confirmed",
            "Order confirmed",
            "Your payment is confirmed and your order is secured.",
        ],
        [
            "picking",
            "Preparing your order",
            "Our team is gathering your items.",
        ],
        [
            "inspection",
            "Quality check",
            "We are checking your items and quantities before packaging.",
        ],
        [
            "packaging",
            "Carefully packaging",
            "Your checked items are being securely packaged.",
        ],
        [
            "packed",
            "Packed and ready",
            "Your order has passed its quality check and is securely packaged.",
        ],
        [
            "shipped",
            $pickup ? "Ready for pickup" : "On its way",
            $pickup
                ? "Your order is ready for collection."
                : "Your order has left our store and is on its way.",
        ],
        [
            "delivered",
            $pickup ? "Collected" : "Delivered",
            $pickup
                ? "Your order has been collected."
                : "Your order has been delivered.",
        ],
    ];
    $status = $order["status"];
    $current =
        $status === "pending"
            ? "pending"
            : ($status === "cancelled"
                ? "cancelled"
                : ($status === "delivered" || $status === "completed"
                    ? "delivered"
                    : ($status === "shipped"
                        ? "shipped"
                        : "confirmed")));
    if ($status === "processing" && $p) {
        $current = match ($p["stage"]) {
            "inspection", "correction_wait" => "inspection",
            "packaging" => "packaging",
            "ready" => "packed",
            default => (int) $p["inspection_round"] > 0
                ? "inspection"
                : (isset($times["picking"])
                    ? "picking"
                    : "confirmed"),
        };
    }
    $steps = [];
    foreach ($definitions as [$key, $label, $message]) {
        $steps[] = [
            "key" => $key,
            "label" => $label,
            "message" => $message,
            "date" => $times[$key] ?? null,
            "state" =>
                $key === $current
                    ? "current"
                    : (isset($times[$key])
                        ? "complete"
                        : "upcoming"),
        ];
    }
    $message =
        $current === "pending"
            ? "Complete payment to confirm your order."
            : ($current === "cancelled"
                ? "This order has been cancelled."
                : "");
    foreach ($definitions as [$key, $label, $copy]) {
        if ($key === $current) {
            $message = $copy;
        }
    }
    if ($p && $p["stage"] === "stock_hold") {
        $message =
            "We are reviewing an item availability issue. Our team will contact you if a decision is needed.";
    }
    return [
        "current" => $current,
        "message" => $message,
        "steps" => $steps,
        "updated_at" =>
            $p["updated_at"] ?? ($order["updated_at"] ?? $order["created_at"]),
        "stock_exception" => (bool) ($p && $p["stage"] === "stock_hold"),
    ];
}
