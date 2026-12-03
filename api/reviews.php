<?php
// backend/reviews.php
require_once __DIR__ . '/../app/db.php';
require_once __DIR__ . '/../app/security.php';
require_once __DIR__.'/../app/review_images.php';

header('Content-Type: application/json');

// --- Self-healing Schema ---
if ($config['DB_AUTO_REPAIR'] ?? false) {
    try {
        $pdo->exec("CREATE TABLE IF NOT EXISTS product_reviews (
            id INT AUTO_INCREMENT PRIMARY KEY,
            user_id INT NOT NULL,
            product_id INT NOT NULL,
            rating INT NOT NULL CHECK (rating BETWEEN 1 AND 5),
            comment TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
            UNIQUE KEY unique_user_product (user_id, product_id)
        )");
    } catch (Exception $e) {
        error_log("Reviews schema self-healing failed: " . $e->getMessage());
    }
}

// GET: Fetch reviews for a product
if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $productId = (int)($_GET['product_id'] ?? 0);

    if ($productId <= 0) {
        http_response_code(400);
        echo json_encode(['success' => false, 'error' => 'product_id is required']);
        exit;
    }

    try {
        $stmt = $pdo->prepare("
            SELECT r.id, r.rating, r.comment, r.created_at, 
                   u.name as user_name, u.avatar_text
            FROM product_reviews r
            JOIN users u ON r.user_id = u.id
            WHERE r.product_id = ? AND r.is_hidden = 0
            ORDER BY r.created_at DESC
        ");
        $stmt->execute([$productId]);
        $reviews = $stmt->fetchAll(PDO::FETCH_ASSOC);

        foreach($reviews as &$review)$review['images']=reviewImages($pdo,(int)$review['id']);unset($review);
        // Calculate average rating
        $avgStmt = $pdo->prepare("SELECT AVG(rating) as avg_rating, COUNT(*) as total FROM product_reviews WHERE product_id = ? AND is_hidden = 0");
        $avgStmt->execute([$productId]);
        $stats = $avgStmt->fetch(PDO::FETCH_ASSOC);

        echo json_encode([
            'success' => true,
            'data' => [
                'reviews' => $reviews,
                'average_rating' => round((float)($stats['avg_rating'] ?? 0), 1),
                'total_reviews' => (int)($stats['total'] ?? 0)
            ]
        ]);
    } catch (Exception $e) {
        error_log("Reviews fetch error: " . $e->getMessage());
        http_response_code(500);
        echo json_encode(['success' => false, 'error' => 'Failed to fetch reviews']);
    }
    exit;
}

// POST: Submit a review
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $userId = authenticate($pdo);
    checkRateLimit($pdo,10,600,'review_submit');

    $content = trim(file_get_contents("php://input"));
    if(strlen($content)>9*1024*1024)sendResponse(false,'Review attachments are too large.',null,413);
    $decoded = json_decode($content, true);
    if(!is_array($decoded))sendResponse(false,'Invalid review.',null,400);

    $productId = (int)($decoded['product_id'] ?? 0);
    $rating = (int)($decoded['rating'] ?? 0);
    if(!is_string($decoded['comment']??null)||strlen(trim($decoded['comment']))<1||strlen($decoded['comment'])>4000)sendResponse(false,'Write a review of 1–4000 characters.',null,400);
    $comment = sanitizeInput($decoded['comment']);
    $createdFiles=[];$retiredFiles=[];

    if ($productId <= 0 || $rating < 1 || $rating > 5) {
        http_response_code(400);
        echo json_encode(['success' => false, 'error' => 'Valid product_id and rating (1-5) are required']);
        exit;
    }

    try {
        // Verify user has purchased this product
        $purchaseCheck = $pdo->prepare("
            SELECT COUNT(*) as purchased FROM orders o
            JOIN order_items oi ON o.id = oi.order_id
            WHERE o.user_id = ? AND oi.product_id = ? AND o.status IN ('processing', 'shipped', 'delivered')
        ");
        $purchaseCheck->execute([$userId, $productId]);
        $hasPurchased = $purchaseCheck->fetch(PDO::FETCH_ASSOC)['purchased'] > 0;

        if (!$hasPurchased) {
            http_response_code(403);
            echo json_encode(['success' => false, 'error' => 'You can only review products you have purchased']);
            exit;
        }

        $pictures=array_key_exists('images',$decoded)?prepareReviewImages($decoded['images']):null;
        $pdo->beginTransaction();
        $pdo->prepare("SELECT id FROM products WHERE id=? FOR UPDATE")->execute([$productId]);

        // Check if user already reviewed this product
        $existingCheck = $pdo->prepare("SELECT id FROM product_reviews WHERE user_id = ? AND product_id = ?");
        $existingCheck->execute([$userId, $productId]);

        $existing=$existingCheck->fetch(PDO::FETCH_ASSOC);
        if ($existing) {
            $reviewId=(int)$existing['id'];
            // Update existing review
            $stmt = $pdo->prepare("UPDATE product_reviews SET rating = ?, comment = ?, created_at = NOW() WHERE id = ?");
            $stmt->execute([$rating, $comment, $reviewId]);
        } else {
            // Insert new review
            $stmt = $pdo->prepare("INSERT INTO product_reviews (user_id, product_id, rating, comment) VALUES (?, ?, ?, ?)");
            $stmt->execute([$userId, $productId, $rating, $comment]);
            $reviewId=(int)$pdo->lastInsertId();
        }

        if($pictures!==null){
            $q=$pdo->prepare('SELECT filename FROM product_review_images WHERE review_id=?');$q->execute([$reviewId]);$retiredFiles=$q->fetchAll(PDO::FETCH_COLUMN);
            $pdo->prepare('DELETE FROM product_review_images WHERE review_id=?')->execute([$reviewId]);
            $dir=__DIR__.'/data/review_images';if(!is_dir($dir)&&!mkdir($dir,0700,true))throw new RuntimeException('Picture storage unavailable.');
            foreach($pictures as $position=>$bytes){$id=bin2hex(random_bytes(16));$filename=$id.'.jpg';$path=$dir.'/'.$filename;
                $createdFiles[]=$path;if(file_put_contents($path,$bytes,LOCK_EX)!==strlen($bytes))throw new RuntimeException('Picture storage unavailable.');chmod($path,0600);
                $pdo->prepare('INSERT INTO product_review_images(id,review_id,filename,position) VALUES(?,?,?,?)')->execute([$id,$reviewId,$filename,$position]);
            }
        }

        // Update the product's average rating with row locking to prevent race conditions
        $lockStmt = $pdo->prepare("SELECT rating FROM products WHERE id = ? FOR UPDATE");
        $lockStmt->execute([$productId]);
        
        $avgStmt = $pdo->prepare("SELECT AVG(rating) as avg_rating FROM product_reviews WHERE product_id = ? AND is_hidden = 0");
        $avgStmt->execute([$productId]);
        $newAvg = round((float)$avgStmt->fetch(PDO::FETCH_ASSOC)['avg_rating'], 1);

        $updateProduct = $pdo->prepare("UPDATE products SET rating = ? WHERE id = ?");
        $updateProduct->execute([$newAvg, $productId]);
        
        $pdo->commit();
        $createdFiles=[];
        foreach($retiredFiles as $filename)if(preg_match('/^[a-f0-9]{32}\.jpg$/D',$filename))@unlink(__DIR__.'/data/review_images/'.$filename);

        $userName = getUserName($userId, $pdo);
        logger('ok', 'REVIEWS', "User {$userName} reviewed product #{$productId} with {$rating} stars");

        echo json_encode(['success' => true, 'message' => 'Review submitted successfully', 'new_average' => $newAvg]);
    } catch (Throwable $e) {
        foreach($createdFiles as $path)if(is_file($path))@unlink($path);
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        error_log("Review submission error: " . $e->getMessage());
        http_response_code($e instanceof InvalidArgumentException?400:500);
        echo json_encode(['success' => false, 'error' => $e instanceof InvalidArgumentException?$e->getMessage():'Failed to submit review']);
    }
    exit;
}
