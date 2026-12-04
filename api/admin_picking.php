<?php
require_once __DIR__ . "/../app/cors_middleware.php";
require_once __DIR__ . "/../app/db.php";
require_once __DIR__ . "/../app/security.php";
require_once __DIR__ . "/../app/picking_workflow.php";
require_once __DIR__."/../app/shortage_workflow.php";
require_once __DIR__."/../app/customer_order_timeline.php";
header("Content-Type: application/json");
header("Cache-Control: no-store");
$actor = requireRole(["super", "store_manager", "picker"], $pdo);
$role = getUserRole($actor, $pdo);
$manager = in_array($role, ["super", "store_manager"], true);
try {
    if ($_SERVER["REQUEST_METHOD"] === "GET") {
        $st = $pdo->prepare(
            "SELECT * FROM picker_shifts WHERE user_id=? AND closed_at IS NULL ORDER BY id DESC LIMIT 1",
        );
        $st->execute([$actor]);
        $shift = $st->fetch(PDO::FETCH_ASSOC) ?: null;
        $where = $manager
            ? "1=1"
            : "(p.picker_id=? OR p.inspector_id=? OR (p.stage='inspection' AND p.picker_id<>?))";
        $args = $manager ? [] : [$actor, $actor, $actor];
        $filter = $_GET["stage"] ?? "";
        if ($filter !== "") {
            if (
                !in_array(
                    $filter,
                    [
                        "queued",
                        "offered",
                        "picking",
                        "inspection",
                        "correction_wait",
                        "stock_hold",
                        "packaging",
                        "ready",
                    ],
                    true,
                )
            ) {
                throw new InvalidArgumentException("Invalid workflow stage.");
            }
            $where .= " AND p.stage=?";
            $args[] = $filter;
        }
        $page = max(1, (int) ($_GET["page"] ?? 1));
        $offset = ($page - 1) * 100;
        $st = $pdo->prepare(
            "SELECT COUNT(*) FROM picking_orders p WHERE $where AND p.stage NOT IN ('closed','dispatched')",
        );
        $st->execute($args);
        $total = (int) $st->fetchColumn();
        $st = $pdo->prepare(
            "SELECT p.*,o.delivery_method,o.status order_status,u.name picker_name,i.name inspector_name FROM picking_orders p JOIN orders o ON o.id=p.order_id LEFT JOIN users u ON u.id=p.picker_id LEFT JOIN users i ON i.id=p.inspector_id WHERE $where AND p.stage NOT IN ('closed','dispatched') ORDER BY p.queued_at,p.order_id LIMIT 100 OFFSET $offset",
        );
        $st->execute($args);
        $rows = $st->fetchAll(PDO::FETCH_ASSOC);
        $eventsByOrder = [];
        if ($rows) {
            $ids = array_column($rows, 'order_id');
            $placeholders = implode(',', array_fill(0, count($ids), '?'));
            $events = $pdo->prepare("SELECT order_id,status_key,created_at FROM order_status_logs WHERE order_id IN ($placeholders) ORDER BY id");
            $events->execute($ids);
            foreach ($events->fetchAll(PDO::FETCH_ASSOC) as $event) $eventsByOrder[(int)$event['order_id']][] = $event;
        }
        foreach ($rows as &$row) {
            $row['customer_timeline'] = customerOrderTimelineFromState(
                ['id'=>(int)$row['order_id'],'status'=>$row['order_status'],'delivery_method'=>$row['delivery_method'],'created_at'=>$row['queued_at']],
                $row,
                $eventsByOrder[(int)$row['order_id']] ?? [],
            );
            $row["items"] = pickingLines($pdo, (int) $row["order_id"]);
            $st = $pdo->prepare(
                "SELECT id,kind,assigned_at,accepted_at,finished_at,outcome,reason FROM picking_assignments WHERE order_id=? ORDER BY id DESC LIMIT 10",
            );
            $st->execute([$row["order_id"]]);
            $row["assignment_history"] = $st->fetchAll(PDO::FETCH_ASSOC);
        }
        unset($row);
        $incidents = [];
        $staff = [];
        if ($manager) {
            $incidents = $pdo
                ->query(
                    "SELECT c.*,u.name picker_name FROM picking_incidents c LEFT JOIN users u ON u.id=c.picker_id WHERE c.state='pending' ORDER BY c.id LIMIT 100",
                )
                ->fetchAll(PDO::FETCH_ASSOC);
            $staff = $pdo
                ->query(
                    "SELECT u.id,u.name,s.available,s.id shift_id FROM users u LEFT JOIN picker_shifts s ON s.user_id=u.id AND s.closed_at IS NULL WHERE u.role='picker' AND u.status='Active' ORDER BY u.name",
                )
                ->fetchAll(PDO::FETCH_ASSOC);
        }
        $counts = $pdo
            ->query(
                "SELECT stage,COUNT(*) count FROM picking_orders GROUP BY stage",
            )
            ->fetchAll(PDO::FETCH_ASSOC);
        sendResponse(true, "Picking workspace loaded.", [
            "orders" => $rows,
            "shortage_refunds" => $manager ? $pdo->query("SELECT id,order_id,quantity,COALESCE(refund_cents,credit_cents) credit_cents,state FROM picking_shortages WHERE state IN ('refund_requested','replacement_refund_requested') ORDER BY id LIMIT 100")->fetchAll(PDO::FETCH_ASSOC) : [],
            "customer_outreach" => $manager ? $pdo->query("SELECT x.shortage_id,s.order_id,x.stage,x.channel,x.status,q.status queue_status,q.attempts FROM shortage_outreach x JOIN picking_shortages s ON s.id=x.shortage_id LEFT JOIN notification_queue q ON q.id=x.queue_id WHERE s.state='awaiting_customer' ORDER BY x.id DESC LIMIT 100")->fetchAll(PDO::FETCH_ASSOC) : [],
            "late_topups" => $manager ? $pdo->query("SELECT reference,shortage_id,amount_cents FROM picking_topups WHERE status='late_refund_due' ORDER BY created_at LIMIT 100")->fetchAll(PDO::FETCH_ASSOC) : [],
            "page" => $page,
            "total" => $total,
            "shift" => $shift,
            "quality" =>
                $role === "picker" ? pickingQuality($pdo, $actor) : null,
            "incidents" => $incidents,
            "pickers" => $staff,
            "counts" => $counts,
            "queue_last_run_at"=>$pdo->query("SELECT last_run_at FROM picking_queue_lock WHERE id=1")->fetchColumn(),
                "as_of" => gmdate("c"),
            "server_time" => time() * 1000,
            "rules" =>
                "Oldest eligible orders first. Idle staff before additional work. Workload per available hour, quality advantage capped at 15%, neutral new-picker history. Two missed acknowledgements pause availability.",
        ]);
    }
    if ($_SERVER["REQUEST_METHOD"] !== "POST") {
        sendResponse(false, "Method not allowed.", null, 405);
    }
    $body = json_decode(file_get_contents("php://input"), true);
    if (!is_array($body)) {
        throw new InvalidArgumentException("A JSON request is required.");
    }
    $action = $body["action"] ?? "";
    $key = $body["operation_key"] ?? "";
    if (!is_string($key) || !preg_match('/^[a-zA-Z0-9-]{20,64}$/D', $key)) {
        throw new InvalidArgumentException(
            "A stable operation key is required.",
        );
    }
    $hash = hash("sha256", "picking:" . json_encode($body));
    pickingLock($pdo);
    $st = $pdo->prepare(
        "SELECT * FROM staff_workflow_operations WHERE operation_key=?",
    );
    $st->execute([$key]);
    $old = $st->fetch(PDO::FETCH_ASSOC);
    if ($old) {
        if (
            (int) $old["actor_id"] !== $actor ||
            !hash_equals($old["request_hash"], $hash)
        ) {
            throw new InvalidArgumentException(
                "Retry the original action with its original operation key.",
            );
        }
        $pdo->commit();
        sendResponse(
            true,
            "Action already recorded.",
            json_decode($old["result_json"], true),
        );
    }
    $result = [];
    $now = pickingNow();
    if ($action === "availability") {
        if ($role !== "picker") {
            throw new InvalidArgumentException(
                "Only pickers manage their own shift availability.",
            );
        }
        $mode = $body["mode"] ?? "";
        if (!in_array($mode, ["start", "resume", "pause", "end"], true)) {
            throw new InvalidArgumentException(
                "Choose start, resume, pause or end.",
            );
        }
        $st = $pdo->prepare(
            "SELECT * FROM picker_shifts WHERE user_id=? AND closed_at IS NULL ORDER BY id DESC LIMIT 1",
        );
        $st->execute([$actor]);
        $shift = $st->fetch(PDO::FETCH_ASSOC);
        $st = $pdo->prepare(
            "SELECT COUNT(*) FROM picking_orders WHERE (picker_id=? AND stage IN ('offered','picking')) OR (inspector_id=? AND stage IN ('inspection','packaging'))",
        );
        $st->execute([$actor, $actor]);
        if ((int) $st->fetchColumn() > 0) {
            throw new InvalidArgumentException(
                "Finish or arrange a reviewed reassignment of your active work before changing availability.",
            );
        }
        if ($mode === "start") {
            if ($shift) {
                throw new InvalidArgumentException(
                    "Your shift is already open.",
                );
            }
            $st = $pdo->prepare(
                "SELECT * FROM picker_shifts WHERE user_id=? ORDER BY id DESC LIMIT 1",
            );
            $st->execute([$actor]);
            $previous = $st->fetch(PDO::FETCH_ASSOC);
            if (
                $previous &&
                substr($previous["opened_at"], 0, 10) === gmdate("Y-m-d")
            ) {
                if (
                    strtotime($previous["opened_at"] . " UTC") <
                    time() - 43200
                ) {
                    throw new InvalidArgumentException(
                        "Your twelve-hour shift window has ended for today.",
                    );
                }
                $pdo->prepare(
                    "UPDATE picker_shifts SET closed_at=NULL,available=1,available_since=?,missed_streak=0 WHERE id=?",
                )->execute([$now, $previous["id"]]);
            } else {
                $pdo->prepare(
                    "INSERT INTO picker_shifts(user_id,opened_at,available_since) VALUES(?,?,?)",
                )->execute([$actor, $now, $now]);
            }
        } else {
            if (!$shift) {
                throw new InvalidArgumentException("Start a shift first.");
            }
            $available = in_array($mode, ["resume"], true);
            $seconds =
                (int) $shift["available_seconds"] +
                ($shift["available_since"]
                    ? max(
                        0,
                        time() - strtotime($shift["available_since"] . " UTC"),
                    )
                    : 0);
            $pdo->prepare(
                "UPDATE picker_shifts SET available=?,available_since=?,available_seconds=?,closed_at=?,missed_streak=CASE WHEN ?=1 THEN 0 ELSE missed_streak END WHERE id=?",
            )->execute([
                $available ? 1 : 0,
                $available ? $now : null,
                $seconds,
                $mode === "end" ? $now : null,
                $available ? 1 : 0,
                $shift["id"],
            ]);
        }
        workflowAudit($pdo, $actor, "picking.availability", "picker", $actor, [
            "mode" => $mode,
        ]);
    } elseif ($action === "report_customer_incident") {
        if (!$manager || ($body["reviewed"] ?? false) !== true) {
            throw new InvalidArgumentException(
                "A supervisor must review the customer finding before recording it.",
            );
        }
        $id = adminWholeNumber($body["order_id"] ?? null, "Order", 1);
        $line = adminWholeNumber($body["line_id"] ?? null, "Order line", 1);
        $reason = workflowReason($body);
        $kind = $body["kind"] ?? "";
        if (!in_array($kind, ["wrong_item", "missing_item"], true)) {
            throw new InvalidArgumentException("Choose wrong or missing item.");
        }
        $st = $pdo->prepare(
            "SELECT p.picker_id FROM picking_orders p JOIN orders o ON o.id=p.order_id JOIN order_items i ON i.order_id=o.id WHERE p.order_id=? AND i.id=? AND o.status IN ('shipped','delivered','completed') AND p.picker_id IS NOT NULL",
        );
        $st->execute([$id, $line]);
        $picker = $st->fetchColumn();
        if (!$picker) {
            throw new InvalidArgumentException(
                "Choose a line from a dispatched order with a recorded picking assignment.",
            );
        }
        $st = $pdo->prepare(
            "SELECT id FROM picking_incidents WHERE order_id=? AND line_id=?",
        );
        $st->execute([$id, $line]);
        if ($st->fetchColumn()) {
            throw new InvalidArgumentException(
                "A finding already exists for this order line. Review that finding instead of duplicating the same error.",
            );
        }
        $pdo->prepare(
            "INSERT INTO picking_incidents(order_id,line_id,picker_id,kind,source,details,created_at) VALUES(?,?,?,?,'customer',?,?)",
        )->execute([$id, $line, $picker, $kind, $reason, $now]);
        workflowAudit($pdo, $actor, "picking.customer_finding", "order", $id, [
            "line_id" => $line,
            "reason" => $reason,
        ]);
    } elseif ($action === "review_incident") {
        if (!$manager) {
            throw new InvalidArgumentException(
                "A supervisor must review failure attribution.",
            );
        }
        $id = adminWholeNumber($body["incident_id"] ?? null, "Incident", 1);
        $reason = workflowReason($body);
        if (
            ($body["reviewed"] ?? false) !== true ||
            !is_bool($body["confirmed"] ?? null)
        ) {
            throw new InvalidArgumentException(
                "Review and explicitly confirm or dismiss attribution.",
            );
        }
        $st = $pdo->prepare(
            "UPDATE picking_incidents SET state=?,reviewer_id=?,review_reason=?,reviewed_at=? WHERE id=? AND state='pending'",
        );
        $st->execute([
            $body["confirmed"] ? "confirmed" : "dismissed",
            $actor,
            $reason,
            $now,
            $id,
        ]);
        if (!$st->rowCount()) {
            throw new InvalidArgumentException(
                "This incident has already changed. Refresh before reviewing.",
            );
        }
        workflowAudit(
            $pdo,
            $actor,
            "picking.incident_review",
            "picking_incident",
            $id,
            ["confirmed" => $body["confirmed"], "reason" => $reason],
        );
    } else {
        $id = adminWholeNumber($body["order_id"] ?? null, "Order", 1);
        $st = $pdo->prepare(
            "SELECT p.*,o.status order_status,o.user_id,o.delivery_method FROM picking_orders p JOIN orders o ON o.id=p.order_id WHERE p.order_id=?",
        );
        $st->execute([$id]);
        $order = $st->fetch(PDO::FETCH_ASSOC);
        if (!$order) {
            throw new InvalidArgumentException(
                "Order is not in the picking workflow.",
            );
        }
        if (
            (int) $order["version"] !==
            adminWholeNumber($body["expected_version"] ?? null, "Order version")
        ) {
            throw new InvalidArgumentException(
                "This order changed. Refresh and review the latest state.",
            );
        }
        if ($order["order_status"] !== "processing") {
            throw new InvalidArgumentException(
                "Only confirmed processing orders can progress through picking.",
            );
        }
        $own = (int) $order["picker_id"] === $actor;
        $inspectionOwner = (int) $order["inspector_id"] === $actor;
        $lines = pickingLines($pdo, $id);
        $st = $pdo->prepare(
            "SELECT COUNT(*) FROM order_missing_items WHERE order_id=? AND status='open'",
        );
        $st->execute([$id]);
        $hasHold = (int) $st->fetchColumn() > 0 || shortageHold($pdo,$id);
        if (
            in_array($action, ["pack", "dispatch"], true) &&
            $order["inspection_passed_at"] &&
            !hash_equals(
                $order["inspection_fingerprint"] ?? "",
                pickingFingerprint($lines),
            )
        ) {
            throw new InvalidArgumentException(
                "Inspected contents changed. A supervisor must reopen inspection before packaging or dispatch.",
            );
        }
        if ($action === "accept") {
            if (
                !$own ||
                $order["stage"] !== "offered" ||
                $order["ack_deadline"] < $now
            ) {
                throw new InvalidArgumentException(
                    "This assignment is not available for you to accept.",
                );
            }
            $pdo->prepare(
                "UPDATE picking_orders SET stage='picking',ack_deadline=NULL WHERE order_id=?",
            )->execute([$id]);
            $pdo->prepare(
                "UPDATE picking_assignments SET accepted_at=?,outcome='picking' WHERE id=?",
            )->execute([$now, $order["assignment_id"]]);
            $pdo->prepare(
                "UPDATE picker_shifts SET missed_streak=0 WHERE id=(SELECT shift_id FROM picking_assignments WHERE id=?)",
            )->execute([$order["assignment_id"]]);
            pickingEvent(
                $pdo,
                $id,
                "picking",
                "Our team is gathering your items.",
            );
            pickingNotify(
                $pdo,
                $id,
                "Preparing your order",
                "Our team is gathering the items for order #" . $id . ".",
            );
        } elseif ($action === "shortage") {
            throw new InvalidArgumentException('Record missing quantity on the item checklist and finish picking. An independent inspector must verify the shortage.');
        } elseif ($action === "submit" || $action === "inspect") {
            $inspection = $action === "inspect";
            if ($hasHold) {
                throw new InvalidArgumentException(
                    "Resolve the stock exception before continuing.",
                );
            }
            if ($inspection) {
                if (
                    $order["stage"] !== "inspection" ||
                    !$inspectionOwner ||
                    $own
                ) {
                    throw new InvalidArgumentException(
                        "An independent assigned inspector must check this order.",
                    );
                }
                if (($body["reviewed"] ?? false) !== true) {
                    throw new InvalidArgumentException(
                        "Confirm the inspection review.",
                    );
                }
                $reason = trim((string)($body['reason']??'')) ?: 'Checklist quantities, variants and condition reviewed.';
            } elseif (!$own || $order["stage"] !== "picking") {
                throw new InvalidArgumentException(
                    "Only the assigned picker can submit this work.",
                );
            }
            $checks = $body["lines"] ?? null;
            if (
                !is_array($checks) ||
                !array_is_list($checks) ||
                count($checks) !== count($lines)
            ) {
                throw new InvalidArgumentException(
                    "Check every order line exactly once.",
                );
            }
            $by = [];
            foreach ($checks as $check) {
                $line = adminWholeNumber($check["line_id"] ?? null, "Line", 1);
                if (isset($by[$line])) {
                    throw new InvalidArgumentException("Duplicate line check.");
                }
                $by[$line] = [
                    "quantity" => isset($check['missing']) ? null : adminWholeNumber($check["quantity"] ?? null, "Checked quantity"),
                    "missing" => isset($check['missing']) ? adminWholeNumber($check['missing'], 'Missing quantity') : null,
                    "checked" => ($check['checked'] ?? false) === true,
                    "confirmed_missing" => ($check['confirmed_missing'] ?? false) === true,
                    "wrong_item" => ($check["wrong_item"] ?? false) === true,
                    "condition_issue" =>
                        ($check["condition_issue"] ?? false) === true,
                ];
            }
            $passed = true;
            $snapshot = [];
            $remaining = 0; $verifiedShortage=false;
            foreach ($lines as $line) {
                $check = $by[$line["id"]] ?? null;
                if (!$check) {
                    throw new InvalidArgumentException(
                        "An order line has not been checked.",
                    );
                }
                if ($check['missing'] !== null) {
                    if (!$check['checked'] || $check['missing'] > (int)$line['quantity']) throw new InvalidArgumentException('Check each item and enter a missing quantity within the ordered amount.');
                    $check['quantity']=(int)$line['quantity']-$check['missing'];
                } else $check['missing']=max(0,(int)$line['quantity']-$check['quantity']);
                $remaining += (int) $line["quantity"];
                $confirmedShortage=$inspection && $check['missing']>0 && $check['confirmed_missing'] && $check['missing']===(int)($line['reported_missing']??0) && !$check['wrong_item'] && !$check['condition_issue'];
                if($inspection && $check['confirmed_missing'] && !$confirmedShortage)throw new InvalidArgumentException('Confirm only the shortage reported by the picker; return mismatched findings for correction.');
                $itemError =
                    $check["wrong_item"] ||
                    $check["quantity"] !== (int) $line["quantity"];
                $bad = $itemError || $check["condition_issue"];
                if (!$inspection && ($check['wrong_item'] || $check['condition_issue'] || $check['quantity']>(int)$line['quantity'])) throw new InvalidArgumentException('Report a valid missing quantity after checking the correct item.');
                if (!$inspection && $check['missing']>0 && !($by[$line['id']]['checked']??false)) throw new InvalidArgumentException('Use the item checklist to submit missing quantities.');
                if($confirmedShortage){shortageCreate($pdo,$order,$line,$check['missing'],$actor);$verifiedShortage=true;}
                $passed = $passed && (!$bad || $confirmedShortage);
                $snapshot[] = [
                    "line_id" => $line["id"],
                    "expected" => (int) $line["quantity"],
                    ...$check,
                ];
                if ($inspection && $itemError && !$confirmedShortage) {
                    $st = $pdo->prepare(
                        "SELECT id FROM picking_incidents WHERE order_id=? AND line_id=?",
                    );
                    $st->execute([$id, $line["id"]]);
                    if (!$st->fetchColumn()) {
                        $pdo->prepare(
                            "INSERT INTO picking_incidents(order_id,line_id,picker_id,kind,details,created_at) VALUES(?,?,?,?,?,?)",
                        )->execute([
                            $id,
                            $line["id"],
                            $order["picker_id"],
                            $check["wrong_item"] ||
                            $check["quantity"] > (int) $line["quantity"]
                                ? "wrong_item"
                                : "missing_item",
                            json_encode([
                                "expected" => (int) $line["quantity"],
                                "actual" => $check,
                                "inspector_note" => $reason,
                            ]),
                            $now,
                        ]);
                    }
                }
            }
            if ($remaining < 1) {
                throw new InvalidArgumentException(
                    "No items remain. Resolve this order through the financial workflow.",
                );
            }
            if (!$inspection) {
                $pdo->prepare('DELETE FROM picking_checklists WHERE order_id=?')->execute([$id]);
                $pdo->prepare('INSERT INTO picking_checklists(order_id,snapshot_json,submitted_by,submitted_at) VALUES(?,?,?,?)')->execute([$id,json_encode($snapshot),$actor,$now]);
                $pdo->prepare("INSERT INTO notifications(user_id,title,message,type,audience,recipient_role) SELECT id,'Inspection ready',?,'info','staff',role FROM users WHERE status='Active' AND role IN ('super','store_manager','picker') AND id<>?")->execute(['Order #'.$id.' is ready for independent inspection.',$actor]);
                $pdo->prepare(
                    "UPDATE picking_orders SET stage='inspection',inspector_id=NULL WHERE order_id=?",
                )->execute([$id]);
                $pdo->prepare(
                    "UPDATE picking_assignments SET outcome='submitted',finished_at=? WHERE id=?",
                )->execute([$now, $order["assignment_id"]]);
                pickingEvent(
                    $pdo,
                    $id,
                    "inspection",
                    "We are checking your items and quantities before packaging.",
                );
                pickingNotify(
                    $pdo,
                    $id,
                    "Quality check",
                    "Order #" . $id . " is being checked before packaging.",
                );
            } else {
                $round = (int) $order["inspection_round"] + 1;
                $pdo->prepare(
                    "INSERT INTO picking_inspections(order_id,round_number,picker_id,inspector_id,passed,snapshot_json,created_at) VALUES(?,?,?,?,?,?,?)",
                )->execute([
                    $id,
                    $round,
                    $order["picker_id"],
                    $actor,
                    $passed ? 1 : 0,
                    json_encode($snapshot),
                    $now,
                ]);
                $pdo->prepare(
                    "UPDATE picking_orders SET stage=?,inspection_round=?,inspection_passed_at=?,inspection_fingerprint=?,inspector_id=? WHERE order_id=?",
                )->execute([
                    $passed ? ($verifiedShortage ? "stock_hold" : "packaging") : "correction_wait",
                    $round,
                    $passed && !$verifiedShortage ? $now : null,
                    $passed && !$verifiedShortage ? pickingFingerprint($lines) : null,
                    $passed ? $actor : null,
                    $id,
                ]);
                if ($passed && !$verifiedShortage) {
                    $pdo->prepare(
                        "UPDATE picking_assignments SET outcome='inspected' WHERE order_id=? AND picker_id=? AND accepted_at IS NOT NULL",
                    )->execute([$id,$order["picker_id"]]);
                    pickingEvent(
                        $pdo,
                        $id,
                        "packaging",
                        "Your items have passed their quality check and are being packaged.",
                    );
                }
                workflowAudit(
                    $pdo,
                    $actor,
                    "picking.inspection",
                    "order",
                    $id,
                    [
                        "passed" => $passed,
                        "round" => $round,
                        "reason" => $reason,
                    ],
                );
            }
        } elseif ($action === "claim_inspection") {
            if($role==='picker'){$st=$pdo->prepare('SELECT id FROM picker_shifts WHERE user_id=? AND closed_at IS NULL AND available=1');$st->execute([$actor]);if(!$st->fetchColumn())throw new InvalidArgumentException('Start or resume your shift before claiming an inspection.');}
            if (
                $own ||
                !in_array(
                    $order["stage"],
                    ["inspection", "packaging", "ready"],
                    true,
                ) ||
                ($order["stage"] !== "inspection" && !$manager)
            ) {
                throw new InvalidArgumentException(
                    "You cannot inspect your own picking work.",
                );
            }
            if (
                ($order["inspector_id"] && !$inspectionOwner) ||
                $order["stage"] !== "inspection"
            ) {
                if (!$manager) {
                    throw new InvalidArgumentException(
                        "Another inspector has claimed this order.",
                    );
                }
                $reason = workflowReason($body);
                workflowAudit(
                    $pdo,
                    $actor,
                    "picking.inspector_override",
                    "order",
                    $id,
                    ["reason" => $reason],
                );
            }
            $st = $pdo->prepare(
                "SELECT COUNT(*) FROM picking_orders WHERE order_id<>? AND ((picker_id=? AND stage IN ('offered','picking')) OR (inspector_id=? AND stage IN ('inspection','packaging')))",
            );
            $st->execute([$id, $actor, $actor]);
            if ((int) $st->fetchColumn() > 0) {
                throw new InvalidArgumentException(
                    "Finish your active work before claiming an inspection.",
                );
            }
            $pdo->prepare(
                "UPDATE picking_orders SET inspector_id=?,stage='inspection',inspection_passed_at=NULL,inspection_fingerprint=NULL,packed_at=NULL WHERE order_id=?",
            )->execute([$actor, $id]);
        } elseif ($action === "pack") {
            if (
                $order["stage"] !== "packaging" ||
                !$inspectionOwner ||
                $own ||
                !$order["inspection_passed_at"]
            ) {
                throw new InvalidArgumentException(
                    "The independent inspector must confirm packaging after approval.",
                );
            }
            if (($body["reviewed"] ?? false) !== true) {
                throw new InvalidArgumentException(
                    "Confirm that the inspected contents are securely packaged.",
                );
            }
            $pdo->prepare(
                "UPDATE picking_orders SET stage='ready',packed_at=? WHERE order_id=?",
            )->execute([$now, $id]);
            pickingEvent(
                $pdo,
                $id,
                "packed",
                "Your order has been checked and securely packaged.",
            );
            pickingNotify(
                $pdo,
                $id,
                "Packed and ready",
                "Order #" .
                    $id .
                    " has passed inspection and is securely packaged.",
            );
        } elseif ($action === "dispatch") {
            if (
                ($body["reviewed"] ?? false) !== true ||
                !$manager ||
                $order["stage"] !== "ready" ||
                !$order["packed_at"] ||
                !$order["inspection_passed_at"] ||
                $hasHold
            ) {
                throw new InvalidArgumentException(
                    "Dispatch requires manager access, approved inspection, packaging and no open stock exceptions.",
                );
            }
            $st = $pdo->prepare(
                "UPDATE orders SET status='shipped',updated_at=? WHERE id=? AND status='processing'",
            );
            $st->execute([$now, $id]);
            if (!$st->rowCount()) {
                throw new InvalidArgumentException(
                    "The order changed before dispatch.",
                );
            }
            $pdo->prepare(
                "UPDATE picking_orders SET stage='dispatched' WHERE order_id=?",
            )->execute([$id]);
            $message =
                $order["delivery_method"] === "pickup"
                    ? "Your order is ready for collection."
                    : "Your order is on its way.";
            pickingEvent($pdo, $id, "shipped", $message);
            pickingNotify(
                $pdo,
                $id,
                $order["delivery_method"] === "pickup"
                    ? "Ready for pickup"
                    : "Order dispatched",
                $message,
            );
            workflowAudit($pdo, $actor, "picking.dispatch", "order", $id, []);
        } elseif ($action === "reassign") {
            if ($hasHold) {
                throw new InvalidArgumentException(
                    "Resolve the stock exception before offering this work to another picker.",
                );
            }
            if (
                !$manager ||
                !in_array(
                    $order["stage"],
                    [
                        "queued",
                        "offered",
                        "picking",
                        "stock_hold",
                        "correction_wait",
                    ],
                    true,
                )
            ) {
                throw new InvalidArgumentException(
                    "Only supervisors can reassign work before inspection.",
                );
            }
            $reason = workflowReason($body);
            if (($body["reviewed"] ?? false) !== true) {
                throw new InvalidArgumentException("Review the reassignment.");
            }
            $target = adminWholeNumber($body["picker_id"] ?? null, "Picker", 1);
            $st = $pdo->prepare(
                "SELECT s.* FROM picker_shifts s JOIN users u ON u.id=s.user_id WHERE s.user_id=? AND s.closed_at IS NULL AND s.available=1 AND u.status='Active' AND u.role='picker' AND NOT EXISTS(SELECT 1 FROM picking_orders p WHERE p.order_id<>? AND ((p.picker_id=u.id AND p.stage IN ('offered','picking')) OR (p.inspector_id=u.id AND p.stage IN ('inspection','packaging'))))",
            );
            $st->execute([$target, $id]);
            $targetShift = $st->fetch(PDO::FETCH_ASSOC);
            if (!$targetShift) {
                throw new InvalidArgumentException(
                    "Choose an available idle picker.",
                );
            }
            if ($order["assignment_id"]) {
                $pdo->prepare(
                    "UPDATE picking_assignments SET outcome='reassigned',finished_at=? WHERE id=?",
                )->execute([$now, $order["assignment_id"]]);
            }
            pickingOffer(
                $pdo,
                $order,
                $targetShift,
                "Supervisor reassignment: " . $reason,
                "reassignment",
            );
            workflowAudit($pdo, $actor, "picking.reassign", "order", $id, [
                "from" => $order["picker_id"],
                "to" => $target,
                "reason" => $reason,
            ]);
        } else {
            throw new InvalidArgumentException("Unknown picking action.");
        }
        $pdo->prepare(
            "UPDATE picking_orders SET version=version+1,updated_at=? WHERE order_id=?",
        )->execute([$now, $id]);
        $result = ["order_id" => $id];
    }
    pickingScheduleLocked($pdo);
    $pdo->prepare(
        "INSERT INTO staff_workflow_operations(operation_key,actor_id,request_hash,result_json) VALUES(?,?,?,?)",
    )->execute([$key, $actor, $hash, json_encode($result)]);
    $pdo->commit();
    sendResponse(true, "Picking workflow updated.", $result);
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    if ($e instanceof InvalidArgumentException) {
        sendResponse(false, $e->getMessage(), ["retryable" => false], 409);
    }
    error_log("Picking workflow: " . $e->getMessage());
    sendResponse(
        false,
        "Unable to save this action. Retry the original request if its outcome is uncertain.",
        null,
        500,
    );
}
