<?php
require_once __DIR__ . '/../app/db.php';
require_once __DIR__ . '/../app/notifications.php';
require_once __DIR__ . '/../app/admin_tool_rules.php';
require_once __DIR__ . '/../app/inventory_utils.php';
require_once __DIR__ . '/../app/checkout.php';

header('Content-Type: application/json');

// Authenticate and Require Roles
try {
    // Branch branching logic removed: Only high-tier staff and marketing can mutate products globally.
    $userId = requireRole(['super', 'store_manager', 'marketing'], $pdo);
    $userName = getUserName($userId, $pdo);
} catch (Exception $e) {
    http_response_code(401);
    echo json_encode(['success' => false, 'message' => 'Unauthorized: Authentication failed']);
    exit;
}

// Self-healing: Ensure table and columns exist
if ($config['DB_AUTO_REPAIR'] ?? false) {
    try {
        // Create categories table for centralized category management
        $pdo->exec("CREATE TABLE IF NOT EXISTS categories (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(100) NOT NULL UNIQUE,
            slug VARCHAR(100) NOT NULL UNIQUE,
            description TEXT,
            icon VARCHAR(50),
            display_order INT DEFAULT 0,
            is_active BOOLEAN DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_display_order (display_order),
            INDEX idx_is_active (is_active)
        )");

        $pdo->exec("CREATE TABLE IF NOT EXISTS products (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(255) NOT NULL,
            description TEXT,
            price DECIMAL(10, 2) NOT NULL,
            category VARCHAR(100),
            image_url VARCHAR(255),
            stock_quantity INT DEFAULT 0,
            colors JSON,
            specs JSON,
            included JSON,
            directions TEXT,
            product_code VARCHAR(100),
            location VARCHAR(255),
            aisle VARCHAR(50),
            rack VARCHAR(50),
            bin VARCHAR(50),
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )");

        $columns = $pdo->query("DESCRIBE products")->fetchAll(PDO::FETCH_COLUMN);
        
        // Ensure new shelving columns exist
        $shelving = ['aisle', 'rack', 'bin'];
        foreach ($shelving as $col) {
            if (!in_array($col, $columns)) {
                $pdo->exec("ALTER TABLE products ADD COLUMN $col VARCHAR(50) AFTER location");
            }
        }

        if (!in_array('directions', $columns)) {
            $pdo->exec("ALTER TABLE products ADD COLUMN directions TEXT AFTER included");
        }
        if (!in_array('included', $columns)) {
            $pdo->exec("ALTER TABLE products ADD COLUMN included JSON AFTER specs");
        }
        if (!in_array('rating', $columns)) {
            $pdo->exec("ALTER TABLE products ADD COLUMN rating DECIMAL(2, 1) DEFAULT 0.0 AFTER directions");
        }
        if (!in_array('gallery', $columns)) {
            $pdo->exec("ALTER TABLE products ADD COLUMN gallery JSON AFTER rating");
        }
        if (!in_array('product_code', $columns)) {
            $pdo->exec("ALTER TABLE products ADD COLUMN product_code VARCHAR(100) AFTER directions");
        }
        if (!in_array('location', $columns)) {
            $pdo->exec("ALTER TABLE products ADD COLUMN location VARCHAR(255) AFTER product_code");
        }
        if (!in_array('discount_percent', $columns)) {
            $pdo->exec("ALTER TABLE products ADD COLUMN discount_percent INT DEFAULT 0 AFTER price");
        }
        if (!in_array('sale_ends_at', $columns)) {
            $pdo->exec("ALTER TABLE products ADD COLUMN sale_ends_at DATETIME DEFAULT NULL AFTER discount_percent");
        }
        if (!in_array('datasheet_url', $columns)) {
            $pdo->exec("ALTER TABLE products ADD COLUMN datasheet_url VARCHAR(500) DEFAULT NULL AFTER sale_ends_at");
        }

        // Performance Indexing
        $indexes = $pdo->query("SHOW INDEX FROM products")->fetchAll(PDO::FETCH_ASSOC);
        $hasCategoryIndex = false;
        foreach ($indexes as $index) {
            if ($index['Key_name'] === 'idx_product_category') {
                $hasCategoryIndex = true;
                break;
            }
        }
        if (!$hasCategoryIndex) {
            $pdo->exec("CREATE INDEX idx_product_category ON products(category)");
        }

        // Normalize empty SKUs and enforce unique product_code when present (multiple NULLs allowed)
        try {
            $pdo->exec("UPDATE products SET product_code = NULL WHERE product_code IS NOT NULL AND TRIM(product_code) = ''");
            $idxRows = $pdo->query("SHOW INDEX FROM products WHERE Key_name = 'uniq_products_product_code'")->fetchAll();
            if (empty($idxRows)) {
                $pdo->exec("CREATE UNIQUE INDEX uniq_products_product_code ON products(product_code)");
            }
        } catch (Exception $e) {
            error_log("Product code unique index skipped: " . $e->getMessage());
        }
    } catch (Exception $e) {
        error_log("Database schema check failed: " . $e->getMessage());
    }
}

/**
 * Empty string → NULL so UNIQUE(product_code) allows multiple unset SKUs.
 */
function normalizeProductCode(?string $code): ?string
{
    if ($code === null) {
        return null;
    }
    $t = trim((string)$code);
    return $t === '' ? null : $t;
}

/**
 * Structured Aisle / Rack / Bin: if any field is set, all three are required.
 * Format: start with alphanumeric, up to 16 chars, internal . _ - allowed (e.g. A1, R2, B03, AA-12).
 */
function validateShelvingComponents(string $aisle, string $rack, string $bin, string $location): ?string
{
    $a = trim((string)$aisle);
    $r = trim((string)$rack);
    $b = trim((string)$bin);
    $loc = trim((string)$location);
    $hasStruct = ($a !== '' || $r !== '' || $b !== '');
    $pattern = '/^[A-Za-z0-9][A-Za-z0-9.\-_]{0,15}$/';
    if ($hasStruct) {
        if ($a === '' || $r === '' || $b === '') {
            return 'Structured shelving requires Aisle, Rack, and Bin (all three). Use free-text Location instead, or fill all three.';
        }
        foreach (['aisle' => $a, 'rack' => $r, 'bin' => $b] as $label => $v) {
            if (!preg_match($pattern, $v)) {
                return "Invalid {$label} format. Use letters/numbers (e.g. A1, R2, B03). Max 16 characters.";
            }
        }
    }
    return null;
}

function assertUniqueProductCode(PDO $pdo, ?string $code, ?int $excludeId = null): ?string
{
    if ($code === null) {
        return null;
    }
    $sql = 'SELECT id FROM products WHERE product_code = ? LIMIT 1';
    $params = [$code];
    if ($excludeId) {
        $sql = 'SELECT id FROM products WHERE product_code = ? AND id != ? LIMIT 1';
        $params = [$code, (int)$excludeId];
    }
    $st = $pdo->prepare($sql);
    $st->execute($params);
    $row = $st->fetch(PDO::FETCH_ASSOC);
    if ($row) {
        return 'Product code "' . $code . '" is already used by another product.';
    }
    return null;
}

$method = $_SERVER['REQUEST_METHOD'];

/**
 * Helper to save base64 string as a file safely
 */
function saveBase64File(string $base64String, array $allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']): string
{
    if (!$base64String) {
        return $base64String;
    }

    if (strpos($base64String, 'data:') === false) {
        return normalizeLocalPath($base64String);
    }

    $dir = __DIR__ . '/uploads/';
    if (!file_exists($dir)) {
        mkdir($dir, 0755, true);
    }

    $parts = explode(',', $base64String);
    if (count($parts) < 2) sendResponse(false,'Invalid upload.',null,400);

    $data = base64_decode($parts[1]);
    if (!$data) sendResponse(false,'Invalid upload.',null,400);

    // Enforce max decoded size (10 MB)
    if (strlen($data) > 10 * 1024 * 1024) {
        error_log('saveBase64File: rejected oversized upload (' . strlen($data) . ' bytes)');
        sendResponse(false,'Upload exceeds 10 MB.',null,400);
    }

    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $mimeType = $finfo->buffer($data);

    if (!in_array($mimeType, $allowedTypes)) {
        sendResponse(false,'Unsupported file type for this field.',null,400);
    }

    $mimeMap = [
        'image/jpeg' => 'jpg',
        'image/png' => 'png',
        'image/webp' => 'webp',
        'application/pdf' => 'pdf'
    ];

    if (str_starts_with($mimeType,'image/')) {
        require_once __DIR__.'/../app/image_optimizer.php';
        try { $optimized=optimizeRasterBytes($data); }
        catch(InvalidArgumentException $e) { sendResponse(false,$e->getMessage(),null,400); }
        $data=$optimized['bytes'];$mimeType=$optimized['mime'];
    }
    $ext = $mimeType==='image/webp' ? 'webp' : ($mimeMap[$mimeType] ?? 'bin');
    $filename = 'file_' . bin2hex(random_bytes(8)) . '.' . $ext;
    $filepath = $dir . $filename;

    if (file_put_contents($filepath, $data)) {
        return 'uploads/' . $filename;
    }

    sendResponse(false,'Unable to store the uploaded file. Retry before saving.',null,500);
}

if ($method === 'POST') {
    $content = trim(file_get_contents("php://input"));
    $decoded = json_decode($content, true);

    if (!is_array($decoded)) {
        http_response_code(400);
        echo json_encode(['error' => 'Invalid JSON payload']);
        exit;
    }

    $action = $decoded['action'] ?? '';
    if(in_array($action,['create','update'],true)){try{validateCatalogInput($decoded);}catch(InvalidArgumentException $e){sendResponse(false,$e->getMessage(),null,400);}}
    if($action==='create'&&getUserRole($userId,$pdo)==='marketing'&&((int)$decoded['stock']!==0||!empty($decoded['variants'])))sendResponse(false,'Inventory managers must create variant stock and opening stock.',null,403);

    if (in_array($action,['bulk_shelving','bulk_status_update','bulk_category_update','bulk_archive'],true)) {
        if(in_array($action,['bulk_shelving','bulk_archive'],true))requireRole(['super','store_manager'],$pdo);
        $ids=$decoded['product_ids']??[];
        if(!is_array($ids)||!$ids||count($ids)>500)sendResponse(false,'Select between 1 and 500 products.',null,400);
        try{foreach($ids as &$pid)$pid=adminWholeNumber($pid,'Product ID',1);unset($pid);}catch(InvalidArgumentException $e){sendResponse(false,$e->getMessage(),null,400);}
        $ids=array_values(array_unique($ids));sort($ids);
        $args=[];
        if($action==='bulk_shelving'){
            $aisle=sanitizeInput($decoded['aisle']??'');$rack=sanitizeInput($decoded['rack']??'');$bin=sanitizeInput($decoded['bin']??'');$location=sanitizeInput($decoded['location']??'');
            if($error=validateShelvingComponents($aisle,$rack,$bin,$location))sendResponse(false,$error,null,400);
            $set='aisle=?,rack=?,bin=?,location=?';$args=[$aisle,$rack,$bin,$location];
        }elseif($action==='bulk_category_update'){
            $category=trim((string)($decoded['category']??''));if(!$category||mb_strlen($category)>100)sendResponse(false,'Choose a valid category.',null,400);
            $set='category=?';$args=[$category];
        }else{
            $status=$action==='bulk_archive'?'archived':($decoded['status']??'');
            if(!in_array($status,$action==='bulk_archive'?['archived']:['active','inactive','out_of_stock'],true))sendResponse(false,'Invalid visibility.',null,400);
            $set='status=?';$args=[$status];
        }
        try{
            $pdo->beginTransaction();$marks=implode(',',array_fill(0,count($ids),'?'));
            $st=$pdo->prepare("SELECT id,version FROM products WHERE id IN ($marks) ORDER BY id FOR UPDATE");$st->execute($ids);$locked=$st->fetchAll(PDO::FETCH_ASSOC);
            if(count($locked)!==count($ids))throw new InvalidArgumentException('Some products no longer exist. Refresh the catalog.');
            foreach($locked as $row)if(!isset($decoded['expected_versions'][(string)$row['id']])||(int)$decoded['expected_versions'][(string)$row['id']]!==(int)$row['version'])throw new InvalidArgumentException('A selected product changed. Refresh before applying this action.');
            $st=$pdo->prepare("UPDATE products SET $set,version=COALESCE(version,0)+1 WHERE id IN ($marks)");$st->execute(array_merge($args,$ids));$updated=$st->rowCount();$pdo->commit();
            logAdminAudit($pdo,$userId,'product.'.$action,'product',implode(',',$ids),['values'=>$args]);sendResponse(true,'Products updated.',['updated'=>$updated]);
        }catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();sendResponse(false,$e instanceof InvalidArgumentException?$e->getMessage():'Unable to update products.',null,$e instanceof InvalidArgumentException?409:500);}
    }

    $name = sanitizeInput($decoded['name'] ?? '');
    $category = sanitizeInput($decoded['category'] ?? '');
    if (empty($category)) $category = 'Gadgets';
    $price = max(0, (float)($decoded['price'] ?? 0));
    try { $shippingFeeInputCents=array_key_exists('shipping_fee',$decoded)?shippingFeeCents($decoded['shipping_fee']):null; }
    catch(InvalidArgumentException $e){sendResponse(false,$e->getMessage(),null,400);}
    $stock = max(0, (int)($decoded['stock'] ?? 0));
    $rating = (float)($decoded['rating'] ?? 0.0);
    $description = sanitizeInput($decoded['description'] ?? '');
    $image_data = $decoded['image'] ?? '';
    $colors = $decoded['colors'] ?? '[]';
    $specs = $decoded['specs'] ?? '{}';
    $included = $decoded['included'] ?? '[]';
    foreach(['colors','specs','included'] as $jsonField)if(is_array($$jsonField))$$jsonField=json_encode($$jsonField,JSON_THROW_ON_ERROR);
    $directions = $decoded['directions'] ?? '';
    $product_code = normalizeProductCode(sanitizeInput($decoded['product_code'] ?? ''));
    $location = sanitizeInput($decoded['location'] ?? '');
    $aisle = sanitizeInput($decoded['aisle'] ?? '');
    $rack = sanitizeInput($decoded['rack'] ?? '');
    $bin = sanitizeInput($decoded['bin'] ?? '');
    $shelvingErr = validateShelvingComponents($aisle, $rack, $bin, $location);
    if ($shelvingErr) {
        http_response_code(400);
        echo json_encode(['success' => false, 'error' => $shelvingErr]);
        exit;
    }
    $gallery_input = $decoded['gallery'] ?? [];
    $variants = $decoded['variants'] ?? [];
    $discount_percent = max(0, min(100, (int)($decoded['discount_percent'] ?? 0)));
    $datasheet_url = sanitizeInput($decoded['datasheet_url'] ?? '');
    
    $sale_ends_at = null;
    if (!empty($decoded['sale_ends_at'])) {
        $raw_date = str_replace('T', ' ', sanitizeInput($decoded['sale_ends_at']));
        if (strlen($raw_date) === 16) $raw_date .= ':00';
        $sale_ends_at = $raw_date;
    }

    if ($action === 'create') {
        $image_url = saveBase64File($image_data, ['image/jpeg', 'image/png', 'image/webp']);
        $directions_url = saveBase64File($directions, ['application/pdf']);

        $gallery_urls = [];
        if (is_array($gallery_input)) {
            foreach ($gallery_input as $img) {
                if ($img) $gallery_urls[] = saveBase64File($img, ['image/jpeg', 'image/png', 'image/webp']);
            }
        }
        $gallery_json = json_encode($gallery_urls);

        if (!$name || !$category) {
            http_response_code(400);
            echo json_encode(['success' => false, 'error' => 'Missing required fields']);
            exit;
        }

        $dupErr = assertUniqueProductCode($pdo, $product_code, null);
        if ($dupErr) {
            http_response_code(409);
            echo json_encode(['success' => false, 'error' => $dupErr]);
            exit;
        }

        try {
            $pdo->beginTransaction();
            $status = $decoded['status'] ?? 'active';
            $stmt = $pdo->prepare("INSERT INTO products (name, category, price, discount_percent, sale_ends_at, datasheet_url, stock_quantity, rating, description, image_url, gallery, colors, specs, included, directions, product_code, location, aisle, rack, bin, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
            $stmt->execute([$name, $category, $price, $discount_percent, $sale_ends_at, $datasheet_url, $stock, $rating, $description, $image_url, $gallery_json, $colors, $specs, $included, $directions_url, $product_code, $location, $aisle, $rack, $bin, $status]);
            $productId = $pdo->lastInsertId();
            $pdo->prepare('UPDATE products SET shipping_fee_cents=? WHERE id=?')->execute([$shippingFeeInputCents??0,$productId]);

            if (is_array($variants)) {
                $varStmt = $pdo->prepare("INSERT INTO product_variants (product_id, sku, attributes, price_modifier, stock_quantity, image_url) VALUES (?, ?, ?, ?, ?, ?)");
                foreach ($variants as $v) {
                    $attr = is_string($v['attributes']??null) ? $v['attributes'] : json_encode($v['attributes'] ?? []);
                    $varStmt->execute([$productId, sanitizeInput($v['sku'] ?? ''), $attr, (float)($v['price_modifier'] ?? 0), (int)($v['stock_quantity'] ?? 0), sanitizeInput($v['image_url'] ?? '')]);
                }
            }

            $pdo->commit();
            
            try {
            if ($stock < 10) {
                $throttleStmt = $pdo->prepare("SELECT id FROM notifications WHERE title = ? AND created_at >= NOW() - INTERVAL 1 DAY LIMIT 1");
                $throttleStmt->execute(["Low Stock Alert: {$name}"]);
                if (!$throttleStmt->fetchColumn()) {
                    $notifService = new NotificationService();
                    $notifService->logAdminNotification("Low Stock Alert: {$name}", "Product '{$name}' is running low (Current: {$stock}).", 'system');
                }
            }

            } catch(Throwable $notificationError) { error_log('Product saved; low-stock notification failed.'); }
            logger('info', 'PRODUCTS', "New product created: {$name} (ID: {$productId}) by {$userName}");
            logAdminAudit($pdo, $userId, 'product.create', 'product', (string)$productId, [
                'name' => $name,
                'product_code' => $product_code,
                'price' => $price,
                'shipping_fee_cents' => $shippingFeeInputCents??0,
                'stock' => $stock,
                'location' => $location,
                'aisle' => $aisle,
                'rack' => $rack,
                'bin' => $bin
            ]);
            echo json_encode(['success' => true, 'id' => $productId, 'image_url' => $image_url]);
        } catch (PDOException $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            error_log("Product creation failed: " . $e->getMessage());
            http_response_code(500);
            echo json_encode(['success' => false, 'error' => 'Failed to create product.']);
        }
    } elseif ($action === 'update') {
        $id = (int)($decoded['id'] ?? 0);
        if (!$id) {
            http_response_code(400);
            echo json_encode(['success' => false, 'error' => 'Product ID is required']);
            exit;
        }

        $image_url = saveBase64File($image_data, ['image/jpeg', 'image/png', 'image/webp']);
        $directions_url = saveBase64File($directions, ['application/pdf']);

        $gallery_urls = [];
        if (is_array($gallery_input)) {
            foreach ($gallery_input as $img) {
                if ($img) $gallery_urls[] = saveBase64File($img, ['image/jpeg', 'image/png', 'image/webp']);
            }
        }
        $gallery_json = json_encode($gallery_urls);

        $dupErr = assertUniqueProductCode($pdo, $product_code, $id);
        if ($dupErr) {
            http_response_code(409);
            echo json_encode(['success' => false, 'error' => $dupErr]);
            exit;
        }

        try {
            $stmt = $pdo->prepare("SELECT image_url, gallery, directions, version, stock_quantity FROM products WHERE id = ?");
            $stmt->execute([$id]);
            $oldProduct = $stmt->fetch(PDO::FETCH_ASSOC);

            if (!$oldProduct) {
                http_response_code(404);
                echo json_encode(['success' => false, 'error' => 'Product not found']);
                exit;
            }

            $pdo->beginTransaction();
            $check=$pdo->prepare('SELECT version,stock_quantity,aisle,rack,bin,location,shipping_fee_cents FROM products WHERE id=? FOR UPDATE');$check->execute([$id]);$locked=$check->fetch(PDO::FETCH_ASSOC);
            if(!$locked){$pdo->rollBack();sendResponse(false,'Product no longer exists. Refresh the catalog.',null,409);}
            if(!isset($decoded['expected_version'],$decoded['expected_physical_stock'])||(int)$decoded['expected_version']!==(int)$locked['version']||(int)$decoded['expected_physical_stock']!==(int)$locked['stock_quantity']){$pdo->rollBack();sendResponse(false,'This product changed while you were editing. Reload it before saving.',null,409);}
            if(getUserRole($userId,$pdo)==='marketing'&&$stock!==(int)$locked['stock_quantity']){$pdo->rollBack();sendResponse(false,'Only inventory managers can change physical stock.',null,403);}
            if(getUserRole($userId,$pdo)==='marketing'){
                foreach(['aisle'=>$aisle,'rack'=>$rack,'bin'=>$bin,'location'=>$location] as $key=>$value)if($value!==($locked[$key]??'')){$pdo->rollBack();sendResponse(false,'Only inventory managers can change shelving.',null,403);}
                $st=$pdo->prepare('SELECT * FROM product_variants WHERE product_id=? ORDER BY id');$st->execute([$id]);$existing=$st->fetchAll(PDO::FETCH_ASSOC);
                $stockById=[];foreach($existing as $v)$stockById[(int)$v['id']]=(int)$v['stock_quantity'];
                if(count($variants)!==count($existing)){$pdo->rollBack();sendResponse(false,'Only inventory managers can add or remove variants.',null,403);}
                foreach($variants as $v)if(!isset($stockById[(int)($v['id']??0)])||$stockById[(int)$v['id']]!==(int)$v['stock_quantity']){$pdo->rollBack();sendResponse(false,'Only inventory managers can change variant stock.',null,403);}
            }
            $reserved=max(0,(int)$locked['stock_quantity']-getAvailableStock($id,$pdo));
            if($stock<$reserved){$pdo->rollBack();sendResponse(false,'Physical stock cannot be lower than active reservations.',null,409);}
            // Explicit catalog visibility is independent from stock availability.
            $newStatus = $decoded['status'] ?? 'active';
            $stmt = $pdo->prepare("UPDATE products SET name = ?, category = ?, price = ?, discount_percent = ?, sale_ends_at = ?, datasheet_url = ?, stock_quantity = ?, rating = ?, description = ?, image_url = ?, gallery = ?, colors = ?, specs = ?, included = ?, directions = ?, product_code = ?, location = ?, aisle = ?, rack = ?, bin = ?, status = ?, version = COALESCE(version,0) + 1 WHERE id = ?");
            $stmt->execute([$name, $category, $price, $discount_percent, $sale_ends_at, $datasheet_url, $stock, $rating, $description, $image_url, $gallery_json, $colors, $specs, $included, $directions_url, $product_code, $location, $aisle, $rack, $bin, $newStatus, $id]);
            $pdo->prepare('UPDATE products SET shipping_fee_cents=? WHERE id=?')->execute([$shippingFeeInputCents??(int)$locked['shipping_fee_cents'],$id]);
            
            if ($stmt->rowCount() === 0) {
                $pdo->rollBack();
                http_response_code(409);
                echo json_encode(['success' => false, 'error' => 'Product was modified by another user. Please refresh and try again.']);
                exit;
            }

            if (is_array($variants)) {
                $keep=[];
                foreach($variants as $v){
                    $attr=is_string($v['attributes']??null)?$v['attributes']:json_encode($v['attributes']??[]);
                    $args=[sanitizeInput($v['sku']??''),$attr,(float)($v['price_modifier']??0),(int)($v['stock_quantity']??0),sanitizeInput($v['image_url']??'')];
                    if(!empty($v['id'])){$owned=$pdo->prepare('SELECT id FROM product_variants WHERE id=? AND product_id=?');$owned->execute([(int)$v['id'],$id]);if(!$owned->fetchColumn()){$pdo->rollBack();sendResponse(false,'A variant no longer belongs to this product. Reload before saving.',null,409);}$existingVariant=checkoutVariant($pdo,['id'=>(int)$id,'variant_id'=>(int)$v['id']],true);if(variantColor($existingVariant)!==variantColor($v)){$historyColor=$pdo->prepare('SELECT id FROM order_items WHERE variant_id=? LIMIT 1');$historyColor->execute([(int)$v['id']]);if($historyColor->fetchColumn()){$pdo->rollBack();sendResponse(false,'A purchased variant must keep its original color. Add a new variant for a different color.',null,409);}}$reservedVariant=(int)$existingVariant['stock_quantity']-availableVariantStock($pdo,(int)$id,$existingVariant,(int)$stock);if((int)$v['stock_quantity']<$reservedVariant){$pdo->rollBack();sendResponse(false,'Variant stock cannot be lower than active reservations.',null,409);}$st=$pdo->prepare('UPDATE product_variants SET sku=?,attributes=?,price_modifier=?,stock_quantity=?,image_url=? WHERE id=? AND product_id=?');$st->execute(array_merge($args,[(int)$v['id'],$id]));$keep[]=(int)$v['id'];}
                    else{$st=$pdo->prepare('INSERT INTO product_variants (sku,attributes,price_modifier,stock_quantity,image_url,product_id) VALUES (?,?,?,?,?,?)');$st->execute(array_merge($args,[$id]));$keep[]=(int)$pdo->lastInsertId();}
                }
                $sql='DELETE FROM product_variants WHERE product_id=?';$args=[$id];if($keep){$sql.=' AND id NOT IN ('.implode(',',array_fill(0,count($keep),'?')).')';$args=array_merge($args,$keep);}$history=$pdo->prepare(str_replace('DELETE FROM product_variants','SELECT id FROM product_variants',$sql). ' AND id IN (SELECT variant_id FROM order_items WHERE variant_id IS NOT NULL)');$history->execute($args);if($history->fetchColumn()){$pdo->rollBack();sendResponse(false,'A purchased variant must be retained for order history. Set stock to zero instead.',null,409);}$pdo->prepare($sql)->execute($args);
            }

            $pdo->commit();
            
            logger('info', 'PRODUCTS', "Product updated (ID: {$id}) by {$userName}");
            logAdminAudit($pdo, $userId, 'product.update', 'product', (string)$id, [
                'shipping_fee_cents' => $shippingFeeInputCents??(int)$locked['shipping_fee_cents'],
                'name' => $name,
                'product_code' => $product_code,
                'price' => $price,
                'stock' => $stock,
                'location' => $location,
                'aisle' => $aisle,
                'rack' => $rack,
                'bin' => $bin
            ]);
            echo json_encode(['success' => true, 'image_url' => $image_url]);
        } catch (PDOException $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            error_log("Product update failed: " . $e->getMessage());
            http_response_code(500);
            echo json_encode(['success' => false, 'error' => 'Failed to update product.']);
        }
    } elseif ($action === 'delete') {
        requireRole(['super','store_manager'],$pdo);
        $id=(int)($decoded['id']??0);
        if(!$id)sendResponse(false,'Product ID is required',null,400);
        $st=$pdo->prepare("UPDATE products SET status='archived',version=COALESCE(version,0)+1 WHERE id=? AND COALESCE(version,0)=?");
        $st->execute([$id,(int)($decoded['expected_version']??-1)]);
        if(!$st->rowCount())sendResponse(false,'Product changed or no longer exists. Reload before archiving.',null,409);
        logAdminAudit($pdo,$userId,'product.archive','product',(string)$id,[]);
        sendResponse(true,'Product archived; stock, media and order history retained.');
    } else {
        http_response_code(400);
        echo json_encode(['success' => false, 'error' => 'Invalid action']);
    }
} else {
    http_response_code(405);
    echo json_encode(['success' => false, 'error' => 'Method not allowed']);
}
