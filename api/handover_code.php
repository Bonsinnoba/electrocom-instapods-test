<?php
require_once __DIR__.'/../app/db.php';require_once __DIR__.'/../app/security.php';require_once __DIR__.'/../app/handover.php';
header('Cache-Control: no-store');$user=authenticate($pdo);
if(($GLOBALS['authenticated_app']??'')!=='storefront')sendResponse(false,'Use your customer account to reveal a handover code.',null,403);
if($_SERVER['REQUEST_METHOD']!=='POST')sendResponse(false,'Method not allowed.',null,405);
checkRateLimit($pdo,10,60,'handover_reveal');
try{$b=json_decode(file_get_contents('php://input'),true);$id=filter_var($b['order_id']??null,FILTER_VALIDATE_INT);if(!$id||$id<1)throw new InvalidArgumentException('Choose an order.');
    $pdo->beginTransaction();$q=$pdo->prepare('SELECT id,status FROM orders WHERE id=? AND user_id=? FOR UPDATE');$q->execute([$id,$user]);$o=$q->fetch(PDO::FETCH_ASSOC);
    if(!$o||$o['status']!=='shipped')throw new InvalidArgumentException('A code is available only for your dispatched order.');
    $result=handoverReveal($pdo,$id);$pdo->commit();sendResponse(true,'Share this code only after receiving your order.',$result);
}catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();sendResponse(false,$e instanceof InvalidArgumentException?$e->getMessage():'Unable to reveal the code.',null,$e instanceof InvalidArgumentException?409:503);}
