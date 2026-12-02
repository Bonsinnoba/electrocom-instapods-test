<?php
require_once __DIR__.'/../app/db.php';
require_once __DIR__.'/../app/security.php';
header('Content-Type: application/json');
requireRole(['super','store_manager','marketing'],$pdo);
if($_SERVER['REQUEST_METHOD']==='GET')sendResponse(true,'Categories loaded',$pdo->query('SELECT * FROM categories ORDER BY display_order,id')->fetchAll(PDO::FETCH_ASSOC));
if($_SERVER['REQUEST_METHOD']!=='POST')sendResponse(false,'Method not allowed',null,405);
$input=json_decode(file_get_contents('php://input'),true);
if(!is_array($input)||!is_array($input['ordered_ids']??null))sendResponse(false,'An ordered list of category IDs is required.',null,400);
$ids=array_map('intval',$input['ordered_ids']);
try{
 $pdo->beginTransaction();$current=array_map('intval',$pdo->query('SELECT id FROM categories ORDER BY id FOR UPDATE')->fetchAll(PDO::FETCH_COLUMN));$sorted=$ids;sort($sorted);
 if($sorted!==$current)throw new InvalidArgumentException('The category list changed. Refresh before reordering.');
 $st=$pdo->prepare('UPDATE categories SET display_order=? WHERE id=?');foreach($ids as $index=>$id)$st->execute([$index+1,$id]);$pdo->commit();sendResponse(true,'Category order saved');
}catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();sendResponse(false,$e instanceof InvalidArgumentException?$e->getMessage():'Unable to save category order.',null,$e instanceof InvalidArgumentException?409:500);}
