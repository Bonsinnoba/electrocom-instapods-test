<?php
require_once __DIR__ . "/admin_review_pickup.php";
function pickingNow(): string
{
    return gmdate("Y-m-d H:i:s");
}
function pickingEvent(PDO $pdo, int $order, string $key, string $message): void
{
    $pdo->prepare(
        "INSERT INTO order_status_logs(order_id,status_key,message) VALUES(?,?,?)",
    )->execute([$order, $key, $message]);
}
function pickingEnqueue(PDO $pdo, int $order): void
{
    $st = $pdo->prepare("SELECT order_id FROM picking_orders WHERE order_id=?");
    $st->execute([$order]);
    if ($st->fetchColumn()) {
        return;
    }
    $st = $pdo->prepare("SELECT status FROM orders WHERE id=?");
    $st->execute([$order]);
    if ($st->fetchColumn() !== "processing") {
        return;
    }
    $st = $pdo->prepare("SELECT quantity FROM order_items WHERE order_id=?");
    $st->execute([$order]);
    $units = $st->fetchAll(PDO::FETCH_COLUMN);
    $effort =
        count($units) +
        array_sum(array_map(fn($q) => min(50, max(0, (int) $q)), $units)) * 0.2;
    $pdo->prepare(
        "INSERT INTO picking_orders(order_id,effort,queued_at,updated_at) VALUES(?,?,?,?)",
    )->execute([$order, max(1, $effort), pickingNow(), pickingNow()]);
}
function pickingQuality(PDO $pdo, int $picker): array
{
    $st = $pdo->prepare(
        "SELECT order_id FROM picking_assignments WHERE picker_id=? AND outcome='inspected' GROUP BY order_id ORDER BY MAX(id) DESC LIMIT 50",
    );
    $st->execute([$picker]);
    $ids = $st->fetchAll(PDO::FETCH_COLUMN);
    $bad = 0;
    $weighted = 0;
    if ($ids) {
        $st = $pdo->prepare(
            'SELECT order_id,MAX(CASE WHEN source=\'customer\' THEN 1.0 ELSE 0.5 END) weight FROM picking_incidents WHERE picker_id=? AND state=\'confirmed\' AND order_id IN (' .
                implode(",", array_fill(0, count($ids), "?")) .
                ") GROUP BY order_id",
        );
        $st->execute([$picker, ...$ids]);
        $failed = $st->fetchAll(PDO::FETCH_ASSOC);
        $bad = count($failed);
        $weighted = array_sum(array_column($failed, "weight"));
    }
    $n = count($ids);
    $accuracy = ($n - $weighted + 10) / ($n + 20);
    $quality = 0.5 + ($accuracy - 0.5) * min(1, $n / 20);
    return [
        "sample" => $n,
        "orders_with_confirmed_errors" => $bad,
        "priority_boost" => round(0.15 * $quality, 6),
    ];
}
function pickingRank(array $shift, array $quality, int $now): float
{
    $seconds =
        (int) $shift["available_seconds"] +
        (!empty($shift["available_since"])
            ? max(0, $now - strtotime($shift["available_since"] . " UTC"))
            : 0);
    return (float) $shift["assigned_units"] /
        max(0.25, $seconds / 3600) /
        (1 + $quality["priority_boost"]);
}
function pickingOffer(
    PDO $pdo,
    array $order,
    array $shift,
    string $reason,
    string $kind = "initial",
): void {
    $now = pickingNow();
    $pdo->prepare(
        "INSERT INTO picking_assignments(order_id,picker_id,shift_id,kind,assigned_at,reason) VALUES(?,?,?,?,?,?)",
    )->execute([
        $order["order_id"],
        $shift["user_id"],
        $shift["id"],
        $kind,
        $now,
        $reason,
    ]);
    $assignment = (int) $pdo->lastInsertId();
    $pdo->prepare(
        "UPDATE picking_orders SET stage='offered',picker_id=?,assignment_id=?,ack_deadline=?,inspector_id=NULL,inspection_passed_at=NULL,inspection_fingerprint=NULL,packed_at=NULL,version=version+1,updated_at=? WHERE order_id=?",
    )->execute([
        $shift["user_id"],
        $assignment,
        gmdate("Y-m-d H:i:s", time() + 120),
        $now,
        $order["order_id"],
    ]);
    $pdo->prepare(
        "UPDATE picker_shifts SET assigned_units=assigned_units+?,last_assignment_at=? WHERE id=?",
    )->execute([
        $kind === "correction" ? 0 : $order["effort"],
        $now,
        $shift["id"],
    ]);
    $pdo->prepare(
        "INSERT INTO notifications(user_id,title,message,type,audience,recipient_role) VALUES(?,'Picking assignment',?,'info','staff','picker')",
    )->execute([
        $shift["user_id"],
        "Order #" .
        $order["order_id"] .
        " is ready to acknowledge in your picking workspace.",
    ]);
}
// Caller must hold the singleton queue lock in a transaction. No browser supplies ranking scores.
function pickingScheduleLocked(PDO $pdo): void
{
    require_once __DIR__.'/shortage_workflow.php';require_once __DIR__.'/staff_access.php';
    shortageOutreachDue($pdo);
    shortageExpireReservations($pdo);
    foreach($pdo->query("SELECT DISTINCT order_id FROM picking_shortages WHERE state IN ('refund_requested','replacement_refund_requested')")->fetchAll(PDO::FETCH_COLUMN) as $heldOrder)shortageRefundCompleted($pdo,(int)$heldOrder);
    $now = pickingNow();
    $st = $pdo->query(
        "SELECT p.*,a.shift_id,o.status order_status FROM picking_orders p JOIN picking_assignments a ON a.id=p.assignment_id JOIN orders o ON o.id=p.order_id WHERE p.stage='offered'",
    );
    foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $row) {
        if ($row["order_status"] !== "processing") {
            $pdo->prepare(
                "UPDATE picking_orders SET stage='closed',version=version+1 WHERE order_id=?",
            )->execute([$row["order_id"]]);
            $pdo->prepare(
                "UPDATE picking_assignments SET outcome='order_closed',finished_at=? WHERE id=?",
            )->execute([$now, $row["assignment_id"]]);
            continue;
        }
        $valid = $pdo->prepare(
            "SELECT id FROM users WHERE id=? AND role='picker' AND status='Active'",
        );
        $valid->execute([$row["picker_id"]]);
        $eligible = (bool) $valid->fetchColumn() && staffAccessAllowed($pdo,(int)$row['picker_id'],'picker');
        if ($eligible && $row["ack_deadline"] > $now) {
            continue;
        }
        $pdo->prepare(
            "UPDATE picking_assignments SET outcome=?,finished_at=? WHERE id=?",
        )->execute([
            $eligible ? "missed" : "ineligible",
            $now,
            $row["assignment_id"],
        ]);
        if ($eligible) {
            $pdo->prepare(
                "UPDATE picker_shifts SET missed_streak=missed_streak+1 WHERE id=?",
            )->execute([$row["shift_id"]]);
            $pdo->prepare(
                "UPDATE picker_shifts SET available_seconds=available_seconds+CASE WHEN available_since IS NULL THEN 0 ELSE GREATEST(0,TIMESTAMPDIFF(SECOND,available_since,UTC_TIMESTAMP())) END,available=0,available_since=NULL WHERE id=? AND missed_streak>=2",
            )->execute([$row["shift_id"]]);
        }
        $pdo->prepare(
            "UPDATE picking_orders SET stage='queued',picker_id=NULL,assignment_id=NULL,ack_deadline=NULL,version=version+1,updated_at=? WHERE order_id=?",
        )->execute([$now, $row["order_id"]]);
    }
    // Closure pauses availability; reopening requires the worker to explicitly resume.
    foreach($pdo->query('SELECT id,user_id FROM picker_shifts WHERE closed_at IS NULL AND available=1')->fetchAll(PDO::FETCH_ASSOC) as $shift){
        if(!staffAccessAllowed($pdo,(int)$shift['user_id'],'picker'))$pdo->prepare("UPDATE picker_shifts SET available_seconds=available_seconds+CASE WHEN available_since IS NULL THEN 0 ELSE GREATEST(0,TIMESTAMPDIFF(SECOND,available_since,UTC_TIMESTAMP())) END,available=0,available_since=NULL WHERE id=?")->execute([$shift['id']]);
    }
    // Stop forgotten shifts after twelve hours; accepted work remains assigned and visible.
    $pdo->prepare(
        "UPDATE picker_shifts SET available=0,available_since=NULL,closed_at=UTC_TIMESTAMP() WHERE closed_at IS NULL AND opened_at<DATE_SUB(UTC_TIMESTAMP(),INTERVAL 12 HOUR)",
    )->execute();
    $orders = $pdo
        ->query(
            "SELECT o.id FROM orders o LEFT JOIN picking_orders p ON p.order_id=o.id WHERE o.status='processing' AND p.order_id IS NULL ORDER BY o.created_at,o.id LIMIT 200",
        )
        ->fetchAll(PDO::FETCH_COLUMN);
    foreach ($orders as $id) {
        pickingEnqueue($pdo, (int) $id);
    }
    $pdo->prepare(
        "UPDATE picking_orders SET stage='correction_wait',version=version+1 WHERE stage='stock_hold' AND NOT EXISTS(SELECT 1 FROM picking_shortages s WHERE s.order_id=picking_orders.order_id AND s.state IN ('awaiting_customer','reserved','refund_requested','replacement_refund_requested','late_refund_due')) AND NOT EXISTS(SELECT 1 FROM order_missing_items m WHERE m.order_id=picking_orders.order_id AND m.status='open')",
    )->execute();
    // Holds do not consume picking capacity and never dispatch automatically.
    $pdo->prepare(
        "UPDATE picking_orders SET stage='closed',version=version+1 WHERE stage NOT IN ('dispatched','closed') AND order_id IN (SELECT id FROM orders WHERE status NOT IN ('processing','shipped'))",
    )->execute();
    $shifts = $pdo
        ->query(
            "SELECT s.* FROM picker_shifts s JOIN users u ON u.id=s.user_id WHERE s.closed_at IS NULL AND s.available=1 AND u.status='Active' AND u.role='picker' AND NOT EXISTS(SELECT 1 FROM picking_orders p WHERE ((p.picker_id=s.user_id AND p.stage IN ('offered','picking')) OR (p.inspector_id=s.user_id AND p.stage IN ('inspection','packaging')))) ORDER BY s.id",
        )
        ->fetchAll(PDO::FETCH_ASSOC);
    $shifts=array_values(array_filter($shifts,fn($s)=>staffAccessAllowed($pdo,(int)$s['user_id'],'picker')));
    foreach ($shifts as &$shift) {
        $shift["quality"] = pickingQuality($pdo, (int) $shift["user_id"]);
        $shift["rank"] = pickingRank($shift, $shift["quality"], time());
    }
    unset($shift);
    usort(
        $shifts,
        fn($a, $b) => $a["rank"] <=> $b["rank"] ?:
        $b["quality"]["priority_boost"] <=> $a["quality"]["priority_boost"] ?:
        strcmp(
            $a["last_assignment_at"] ?? $a["opened_at"],
            $b["last_assignment_at"] ?? $b["opened_at"],
        ) ?:
        (int) $a["user_id"] <=> (int) $b["user_id"],
    );
    $queue = $pdo
        ->query(
            "SELECT p.* FROM picking_orders p JOIN orders o ON o.id=p.order_id WHERE p.stage IN ('queued','correction_wait') AND o.status='processing' AND NOT EXISTS(SELECT 1 FROM picking_shortages s WHERE s.order_id=p.order_id AND s.state IN ('awaiting_customer','reserved','refund_requested','replacement_refund_requested')) AND NOT EXISTS(SELECT 1 FROM order_missing_items m WHERE m.order_id=p.order_id AND m.status='open') ORDER BY CASE WHEN p.stage='correction_wait' THEN 0 ELSE 1 END,p.queued_at,p.order_id",
        )
        ->fetchAll(PDO::FETCH_ASSOC);
    // Offer corrections to their original idle picker before new work. No interruption of accepted work.
    foreach ($shifts as $index => $shift) {
        foreach ($queue as $key => $order) {
            if (
                $order["stage"] === "correction_wait" &&
                (int) $order["picker_id"] === (int) $shift["user_id"]
            ) {
                pickingOffer(
                    $pdo,
                    $order,
                    $shift,
                    "Correction returned to the original available picker.",
                    "correction",
                );
                unset($shifts[$index], $queue[$key]);
                break;
            }
        }
    }
    foreach ($shifts as $shift) {
        foreach ($queue as $key => $order) {
            if ($order["stage"] !== "queued") {
                continue;
            }
            // Avoid immediately re-offering a timed-out order to the same picker.
            $st = $pdo->prepare(
                "SELECT picker_id,outcome,finished_at FROM picking_assignments WHERE order_id=? ORDER BY id DESC LIMIT 1",
            );
            $st->execute([$order["order_id"]]);
            $last = $st->fetch(PDO::FETCH_ASSOC);
            if (
                $last &&
                $last["outcome"] === "missed" &&
                (int) $last["picker_id"] === (int) $shift["user_id"] &&
                strtotime($last["finished_at"] . " UTC") > time() - 60
            ) {
                continue;
            }
            pickingOffer(
                $pdo,
                $order,
                $shift,
                "Idle picker; available-time-adjusted shift workload, capped quality boost and longest waiting tie-break. Score " .
                    round($shift["rank"], 4) .
                    "; quality sample " .
                    $shift["quality"]["sample"] .
                    ".",
            );
            unset($queue[$key]);
            break;
        }
    }
    $pdo->prepare('UPDATE picking_queue_lock SET last_run_at=? WHERE id=1')->execute([pickingNow()]);
}
function pickingLock(PDO $pdo): void
{
    $pdo->beginTransaction();
    if (
        (int) $pdo
            ->query("SELECT id FROM picking_queue_lock WHERE id=1 FOR UPDATE")
            ->fetchColumn() !== 1
    ) {
        throw new RuntimeException("Picking queue lock is not initialized.");
    }
}
function pickingLines(PDO $pdo, int $order): array
{
    $st = $pdo->prepare(
        "SELECT oi.*,p.name,p.product_code,p.image_url,p.aisle,p.rack,p.bin FROM order_items oi LEFT JOIN products p ON p.id=oi.product_id WHERE oi.order_id=? ORDER BY oi.id",
    );
    $st->execute([$order]);
    $lines = $st->fetchAll(PDO::FETCH_ASSOC);
    $st = $pdo->prepare(
        "SELECT product_id,SUM(quantity) quantity FROM order_returns WHERE order_id=? AND source_report_id IS NOT NULL AND restock=0 AND status IN ('processed','inspected') GROUP BY product_id",
    );
    $st->execute([$order]);
    $removed = [];
    foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $r) {
        $removed[$r["product_id"]] = (int) $r["quantity"];
    }
    $check=$pdo->prepare('SELECT snapshot_json FROM picking_checklists WHERE order_id=?');$check->execute([$order]);$submitted=json_decode($check->fetchColumn()?:'[]',true);
    $reported=[];foreach($submitted as $entry)$reported[(int)$entry['line_id']]=$entry;
    foreach ($lines as &$line) {
        $line['reported_missing']=(int)($reported[(int)$line['id']]['missing']??0);
        $take = min(
            (int) $line["quantity"],
            $removed[$line["product_id"]] ?? 0,
        );
        $removed[$line["product_id"]] =
            ($removed[$line["product_id"]] ?? 0) - $take;
        $line["original_quantity"] = $line["quantity"];
        $line["quantity"] = (int) $line["quantity"] - $take;
    }
    unset($line);
    return array_values(array_filter($lines,fn($l)=>(int)$l['quantity']>0));
}
function pickingNotify(
    PDO $pdo,
    int $order,
    string $title,
    string $message,
): void {
    $st = $pdo->prepare(
        "SELECT COUNT(*) FROM notifications n JOIN orders o ON o.user_id=n.user_id WHERE o.id=? AND n.title=? AND n.message=?",
    );
    $st->execute([$order, $title, $message]);
    if (!$st->fetchColumn()) {
        $pdo->prepare(
            "INSERT INTO notifications(user_id,title,message,type,audience) SELECT user_id,?,?,'order','customer' FROM orders WHERE id=? AND user_id IS NOT NULL",
        )->execute([$title, $message, $order]);
    }
}

function pickingFingerprint(array $lines): string
{
    return hash(
        "sha256",
        json_encode(
            array_map(
                fn($l) => [
                    "id" => (int) $l["id"],
                    "product" => (int) $l["product_id"],
                    "quantity" => (int) $l["quantity"],
                    "color" => $l["selected_color"] ?? null,"variant"=>$l["variant_id"]??null,
                ],
                $lines,
            ),
        ),
    );
}
