<?php
require_once __DIR__.'/../app/cors_middleware.php';
require_once __DIR__.'/../app/db.php';
require_once __DIR__.'/../app/security.php';
require_once __DIR__.'/../app/corporate_documents.php';
header('Cache-Control: no-store');
$actor=authenticate($pdo);$role=getUserRole($actor,$pdo);$staff=in_array($role,['super','store_manager','accountant'],true);
if(!$staff&&$role!=='customer')sendResponse(false,'Use your storefront account for quote requests.',null,403);
try{
    if($_SERVER['REQUEST_METHOD']==='GET'){
        if(isset($_GET['document_id'])){
            $id=adminWholeNumber($_GET['document_id'],'Document',1);
            $q=$pdo->prepare('SELECT * FROM corporate_documents WHERE id=?'.($staff?'':" AND user_id=? AND state<>'draft' AND issued_at IS NOT NULL"));$q->execute($staff?[$id]:[$id,$actor]);$doc=$q->fetch(PDO::FETCH_ASSOC);if(!$doc)sendResponse(false,'Document not found.',null,404);
            if(($_GET['format']??'')==='html'){
                require_once __DIR__.'/../app/commercial_document.php';$body=json_decode($doc['body_json'],true);$draft=$doc['state']==='draft';
                header('Content-Type: text/html; charset=utf-8');
                echo renderCommercialDocument(['brand'=>$body['issuer']??eh_brand_invoice_block(),'title'=>($draft?'Draft ':'').($doc['kind']==='quote'?'Quotation':'Invoice'),'number'=>$doc['document_number'],'status'=>($doc['state']==='void'?'VOID - NOT VALID':strtoupper($doc['state'])).(corporateExpired($doc)?' / EXPIRED':''),'recipient'=>$body['institution'],'contact'=>$body['contact'],'email'=>$body['email'],'phone'=>$body['phone'],'address'=>$body['address'],'reference'=>$body['reference'],'lines'=>$body['lines'],'totals'=>['Items subtotal'=>$body['subtotal_cents'],'Discount'=>-$body['discount_cents'],'Tax ('.$body['tax_rate'].'%)'=>$body['tax_cents'],'Delivery / collection'=>$body['shipping_cents']],'total_cents'=>$body['total_cents'],'total_label'=>$doc['kind']==='quote'?'Quoted total':'Amount due','notes'=>($draft?"DRAFT - not issued.\n\n":'').$body['terms']."\n\n".$body['notes']."\n\nThis document is not a payment receipt. Stock and fulfilment are confirmed separately after payment verification.",'facts'=>['Document date'=>gmdate('d M Y',strtotime($doc['issued_at']??$doc['created_at'])),$doc['kind']==='quote'?'Valid until':'Payment due'=>$body['valid_until'],'Currency'=>'GHS','Payment'=>'Not recorded by this document']]);exit;
            }
            sendResponse(true,'Document loaded.',corporateRow($doc,$staff));
        }
        $q=$pdo->prepare('SELECT * FROM corporate_requests'.($staff?'':' WHERE user_id=?').' ORDER BY id DESC LIMIT 100');$q->execute($staff?[]:[$actor]);$requests=array_map(fn($r)=>corporateRow($r,$staff),$q->fetchAll(PDO::FETCH_ASSOC));
        $q=$pdo->prepare('SELECT * FROM corporate_documents'.($staff?'':" WHERE user_id=? AND state<>'draft' AND issued_at IS NOT NULL").' ORDER BY id DESC LIMIT 100');$q->execute($staff?[]:[$actor]);$documents=array_map(fn($r)=>corporateRow($r,$staff),$q->fetchAll(PDO::FETCH_ASSOC));
        sendResponse(true,'Corporate purchasing loaded.',['requests'=>$requests,'documents'=>$documents]);
    }
    if($_SERVER['REQUEST_METHOD']!=='POST')sendResponse(false,'Method not allowed.',null,405);
    if($staff&&!in_array($role,['super','store_manager'],true))sendResponse(false,'Only store managers can prepare or issue commercial documents.',null,403);
    $raw=file_get_contents('php://input');if(strlen($raw)>200000)throw new InvalidArgumentException('Request is too large.');$body=json_decode($raw,true);if(!is_array($body))throw new InvalidArgumentException('A JSON request is required.');
    // Initialize configuration/cache before opening the mutation transaction.
    $settings=eh_merged_super_settings();
    sendResponse(true,'Corporate purchasing updated.',corporateMutate($pdo,$actor,$staff,$body,$settings));
}catch(InvalidArgumentException $e){sendResponse(false,$e->getMessage(),null,409);}catch(Throwable $e){error_log('Corporate documents: '.$e->getMessage());sendResponse(false,'Unable to complete this action. Refresh or retry the original request.',null,500);}
