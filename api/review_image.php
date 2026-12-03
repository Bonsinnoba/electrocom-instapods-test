<?php
require_once __DIR__.'/../app/db.php';require_once __DIR__.'/../app/security.php';
$id=$_GET['id']??'';if(!is_string($id)||!preg_match('/^[a-f0-9]{32}$/D',$id)){http_response_code(404);exit;}
$q=$pdo->prepare('SELECT i.filename,r.is_hidden FROM product_review_images i JOIN product_reviews r ON r.id=i.review_id WHERE i.id=?');$q->execute([$id]);$image=$q->fetch(PDO::FETCH_ASSOC);
if(!$image){http_response_code(404);exit;}
if((int)$image['is_hidden']!==0){$actor=authenticate($pdo,false);if(!$actor||!in_array(getUserRole($actor,$pdo),['super','store_manager','accountant'],true)){http_response_code(404);exit;}}
if(!preg_match('/^[a-f0-9]{32}\.jpg$/D',$image['filename'])){http_response_code(404);exit;}
$path=__DIR__.'/data/review_images/'.$image['filename'];if(!is_file($path)){http_response_code(404);exit;}
header('Content-Type: image/jpeg');header('Cache-Control: no-store');header('X-Content-Type-Options: nosniff');header('Content-Disposition: inline; filename="review-photo.jpg"');readfile($path);
