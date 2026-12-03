<?php
require_once __DIR__ . "/../app/db.php";
require_once __DIR__ . "/../app/security.php";
require_once __DIR__ . "/../app/admin_finance_tools.php";
require_once __DIR__ . "/../app/inventory_utils.php";
require_once __DIR__ . "/../app/brand_settings.php";
require_once __DIR__ . "/../app/checkout.php";
header("Content-Type: application/json");
$actor = requireRole(["super", "store_manager"], $pdo);
try {
    if ($_SERVER["REQUEST_METHOD"] !== "POST") {
        sendResponse(false, "Method not allowed", null, 405);
    }
    $data = json_decode(file_get_contents("php://input"), true);
    if (!is_array($data)) {
        throw new InvalidArgumentException("Invalid request.");
    }
    $action = $data["action"] ?? "sale";
    if (!in_array($action, ["sale", "quote", "recover"], true)) {
        throw new InvalidArgumentException("Invalid checkout action.");
    }
    $key = adminOperationKey($data);
    $hash = hash("sha256", json_encode($data));
    if ($action === "recover") {
        $pdo->beginTransaction();
        $st = $pdo->prepare("SELECT id FROM users WHERE id=? FOR UPDATE");
        $st->execute([$actor]);
        $st = $pdo->prepare(
            'SELECT actor_id,response_json FROM admin_operations WHERE operation_key=? AND operation_type="pos-sale"',
        );
        $st->execute([$key]);
        $operation = $st->fetch(PDO::FETCH_ASSOC);
        if ($operation) {
            if ((int) $operation["actor_id"] !== $actor) {
                throw new InvalidArgumentException(
                    "This sale belongs to another staff member.",
                );
            }
            $reply = json_decode($operation["response_json"], true);
        } else {
            $reply = ["cancelled" => true];
            adminOperationSave(
                $pdo,
                $actor,
                "pos-sale",
                $key,
                hash("sha256", "cancelled"),
                $reply,
            );
        }
        $pdo->commit();
        sendResponse(
            true,
            isset($reply["order_id"])
                ? "Sale was recorded."
                : "No sale was recorded. This operation key is cancelled. Reconcile any collected payment before starting another sale.",
            $reply,
        );
    }
    $items = $data["items"] ?? [];
    if (!is_array($items) || !$items || count($items) > 100) {
        throw new InvalidArgumentException("Select sale items.");
    }
    $items = normalizeCheckoutItems($items);
    usort($items, fn($a,$b)=>[$a['id'],$a['variant_id']??0]<=>[$b['id'],$b['variant_id']??0]);
    $productQuantities=[];$variantQuantities=[];
    foreach($items as $line){$productQuantities[$line['id']]=($productQuantities[$line['id']]??0)+$line['quantity'];if(!empty($line['variant_id']))$variantQuantities[$line['variant_id']]=($variantQuantities[$line['variant_id']]??0)+$line['quantity'];}
    $discount = adminMoney($data["discount_amount"] ?? 0, "Discount", true);
    $note = trim((string) ($data["notes"] ?? ""));
    if (strlen($note) > 500 || ($discount > 0 && strlen($note) < 5)) {
        throw new InvalidArgumentException(
            "Provide a reason for a manual discount (5–500 characters).",
        );
    }
    $pdo->beginTransaction();
    $st = $pdo->prepare("SELECT id FROM users WHERE id=? FOR UPDATE");
    $st->execute([$actor]);
    if (
        $action === "sale" &&
        ($reply = adminOperationReplay($pdo, $actor, "pos-sale", $key, $hash))
    ) {
        $pdo->rollBack();
        sendResponse(true, "Sale already recorded.", $reply);
    }
    $shiftId = adminWholeNumber($data["shift_id"] ?? 0, "Shift ID", 1);
    $st = $pdo->prepare(
        "SELECT id FROM pos_shifts WHERE id=? AND cashier_id=? AND status='open' FOR UPDATE",
    );
    $st->execute([$shiftId, $actor]);
    if (!$st->fetchColumn()) {
        throw new InvalidArgumentException(
            "Open a cash shift before checkout.",
        );
    }
    $lines = [];
    $subtotal = 0;
    foreach ($items as $item) {
        $id=$item['id'];$qty=$item['quantity'];
        $st = $pdo->prepare("SELECT * FROM products WHERE id=? FOR UPDATE");
        $st->execute([$id]);
        $p = $st->fetch(PDO::FETCH_ASSOC);
        if (!$p || $p["status"] !== "active") {
            throw new InvalidArgumentException(
                "A product is no longer available for sale. Refresh the catalog.",
            );
        }
        if (getAvailableStock($id, $pdo) < $productQuantities[$id]) {
            throw new InvalidArgumentException(
                "Insufficient available stock for " . $p["name"] . ".",
            );
        }
        $variant=checkoutVariant($pdo,$item,true);
        if($variant && availableVariantStock($pdo,$id,$variant,(int)$p['stock_quantity'])<$variantQuantities[$variant['id']]) throw new InvalidArgumentException('Insufficient available variant stock.');
        $unit=(int)round(checkoutLinePrice($pdo,$p,$item,true)*100);
        $color=checkoutSelectedColor($pdo,$item,$variant,true);
        $subtotal += $unit * $qty;
        $lines[] = [
            "id" => $id,
            "name" => $p["name"] . ($variant ? " · " . $variant["sku"] : "") . ($color ? " · " . $color : ""),
            "selected_color"=>$color,"variant_id"=>$variant["id"]??null,"variant_sku"=>$variant["sku"]??null,"selected_attributes"=>$variant["attributes"]??null,
            "quantity" => $qty,
            "unit_cents" => $unit,
        ];
    }
    if ($discount > $subtotal) {
        throw new InvalidArgumentException(
            "Discount exceeds the sale subtotal.",
        );
    }
    $settings = eh_merged_super_settings();
    $vat = (float) ($settings["vatRate"] ?? 0);
    $tax = (int) round((($subtotal - $discount) * $vat) / 100);
    $total = $subtotal - $discount + $tax;
    if ($total > 9999999900) {
        throw new InvalidArgumentException(
            "Sale exceeds the supported amount.",
        );
    }
    if ($total <= 0) {
        throw new InvalidArgumentException(
            "The sale total must be greater than zero.",
        );
    }
    $quote = [
        "lines" => $lines,
        "subtotal_cents" => $subtotal,
        "discount_cents" => $discount,
        "tax_cents" => $tax,
        "total_cents" => $total,
    ];
    if ($action === "quote") {
        $pdo->rollBack();
        sendResponse(true, "Sale reviewed.", $quote);
    }
    if (
        adminWholeNumber(
            $data["expected_total_cents"] ?? 0,
            "Reviewed total",
            1,
        ) !== $total
    ) {
        throw new InvalidArgumentException(
            "The sale total changed. Review the updated prices before taking payment.",
        );
    }
    $method = $data["payment_method"] ?? "";
    if (!in_array($method, ["cash", "card_terminal", "momo_terminal"], true)) {
        throw new InvalidArgumentException(
            "Choose a supported payment method.",
        );
    }
    $received = null;
    $reference = trim((string) ($data["payment_reference"] ?? ""));
    if ($method === "cash") {
        $received = adminMoney($data["cash_received"] ?? null, "Cash received");
        if ($received < $total) {
            throw new InvalidArgumentException(
                "Cash received is below the sale total.",
            );
        }
    } elseif (
        ($data["payment_confirmed"] ?? false) !== true ||
        strlen($reference) < 6 ||
        strlen($reference) > 100
    ) {
        throw new InvalidArgumentException(
            "Confirm terminal payment and enter its transaction reference.",
        );
    }
    if ($method !== "cash") {
        $st = $pdo->prepare(
            "SELECT order_id FROM pos_terminal_payments WHERE payment_method=? AND payment_reference=? FOR UPDATE",
        );
        $st->execute([$method, $reference]);
        if ($st->fetchColumn()) {
            throw new InvalidArgumentException(
                "This terminal transaction reference is already recorded. Check recent sales.",
            );
        }
    }
    $customerId = empty($data["customer_id"])
        ? null
        : adminWholeNumber($data["customer_id"], "Customer ID", 1);
    if ($customerId) {
        $st = $pdo->prepare(
            "SELECT id FROM users WHERE id=? AND role='customer'",
        );
        $st->execute([$customerId]);
        if (!$st->fetchColumn()) {
            throw new InvalidArgumentException("Customer account not found.");
        }
    }
    $email = trim((string) ($data["customer_email"] ?? ""));
    if ($email !== "" && !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        throw new InvalidArgumentException("Invalid customer email.");
    }
    $pdo->prepare(
        "INSERT INTO orders(user_id,total_amount,status,payment_method,payment_reference,order_type,cashier_id,customer_email,delivered_at,discount_amount) VALUES (?,?,'delivered',?,?,'pos',?,?,NOW(),?)",
    )->execute([
        $customerId,
        $total / 100,
        $method,
        $reference ?: null,
        $actor,
        $email,
        $discount / 100,
    ]);
    $orderId = (int) $pdo->lastInsertId();
    if ($method !== "cash") {
        $pdo->prepare(
            "INSERT INTO pos_terminal_payments(payment_method,payment_reference,order_id) VALUES (?,?,?)",
        )->execute([$method, $reference, $orderId]);
    }

    foreach ($lines as $line) {
        $pdo->prepare(
            "INSERT INTO order_items(order_id,product_id,quantity,price_at_purchase,variant_id,variant_sku,selected_attributes,selected_color) VALUES (?,?,?,?,?,?,?,?)",
        )->execute([
            $orderId,
            $line["id"],
            $line["quantity"],
            $line["unit_cents"] / 100,
            $line["variant_id"],$line["variant_sku"],$line["selected_attributes"],$line["selected_color"],
        ]);
        if($line["variant_id"]) $pdo->prepare("UPDATE product_variants SET stock_quantity=stock_quantity-? WHERE id=? AND product_id=?")->execute([$line["quantity"],$line["variant_id"],$line["id"]]);
        $pdo->prepare(
            "UPDATE products SET stock_quantity=stock_quantity-?,version=COALESCE(version,0)+1 WHERE id=?",
        )->execute([$line["quantity"], $line["id"]]);
    }
    if ($customerId) {
        $pdo->prepare(
            "UPDATE users SET loyalty_points=loyalty_points+? WHERE id=?",
        )->execute([(int) floor($total / 1000), $customerId]);
    }
    $pdo->prepare(
        "INSERT INTO pos_ledger(cashier_id,shift_id,order_id,transaction_type,payment_method,amount,reference_key,note,metadata) VALUES (?,?,?,'sale',?,?,?,?,?)",
    )->execute([
        $actor,
        $shiftId,
        $orderId,
        $method,
        $total / 100,
        "sale-" . $key,
        $note,
        json_encode($quote + ["cash_received_cents" => $received]),
    ]);
    $reply = $quote + [
        "order_id" => $orderId,
        "change_cents" => $received === null ? 0 : $received - $total,
    ];
    adminOperationSave($pdo, $actor, "pos-sale", $key, $hash, $reply);
    $pdo->commit();
    sendResponse(true, "Sale recorded.", $reply);
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log("POS tool: " . $e->getMessage());
    sendResponse(
        false,
        $e instanceof InvalidArgumentException
            ? $e->getMessage()
            : "Unable to complete checkout. Retry the same reviewed sale to check its outcome.",
        null,
        $e instanceof InvalidArgumentException ? 409 : 500,
    );
}
