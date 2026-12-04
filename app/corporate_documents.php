<?php
require_once __DIR__.'/admin_tool_rules.php';
require_once __DIR__.'/brand_settings.php';
function corporateText(array $body,string $key,int $max,bool $required=false):string {
    $value=$body[$key]??'';
    if(!is_string($value)||mb_strlen($value)>$max||preg_match('/[\x00-\x08\x0b\x0c\x0e-\x1f]/',$value))throw new InvalidArgumentException('Invalid '.$key.'.');
    $value=trim($value);if($required&&$value==='')throw new InvalidArgumentException(ucfirst(str_replace('_',' ',$key)).' is required.');return $value;
}
function corporateContact(array $b):array {
    $data=[];foreach(['institution'=>200,'contact'=>150,'email'=>254,'phone'=>60,'address'=>1000,'reference'=>100] as $key=>$limit)$data[$key]=corporateText($b,$key,$limit,in_array($key,['institution','contact','email','address'],true));
    if(!filter_var($data['email'],FILTER_VALIDATE_EMAIL))throw new InvalidArgumentException('Enter a valid contact email.');return $data;
}
function corporateCents(mixed $value):int {
    if((!is_string($value)&&!is_int($value))||!preg_match('/^\d{1,8}(?:\.\d{1,2})?$/D',(string)$value))throw new InvalidArgumentException('Amounts must be positive GHS values with at most two decimal places.');
    $parts=explode('.',(string)$value);$cents=(int)$parts[0]*100+(int)str_pad($parts[1]??'',2,'0');
    if($cents>2000000000)throw new InvalidArgumentException('Amount is too large.');return $cents;
}
function corporateDraft(array $b,array $settings):array {
    $data=corporateContact($b);$lines=$b['lines']??null;
    if(!is_array($lines)||!array_is_list($lines)||count($lines)<1||count($lines)>100)throw new InvalidArgumentException('Add between 1 and 100 items.');
    $data['lines']=[];$subtotal=0;
    foreach($lines as $line){if(!is_array($line))throw new InvalidArgumentException('Invalid document line.');$qty=adminWholeNumber($line['quantity']??null,'Quantity',1);if($qty>100000)throw new InvalidArgumentException('Quantity is too large.');$unit=corporateCents($line['unit_price']??'');$subtotal+=$unit*$qty;if($subtotal>2000000000)throw new InvalidArgumentException('Document total is too large.');$data['lines'][]=['description'=>corporateText($line,'description',500,true),'code'=>corporateText($line,'code',100),'quantity'=>$qty,'unit_cents'=>$unit];}
    $discount=corporateCents($b['discount']??'0');if($discount>$subtotal)throw new InvalidArgumentException('Discount cannot exceed the items subtotal.');
    $rate=(float)($settings['vatRate']??0);if(!is_finite($rate)||$rate<0||$rate>100)throw new InvalidArgumentException('Store tax configuration needs review.');
    $tax=(int)round(($subtotal-$discount)*$rate/100);$shipping=corporateCents($b['shipping']??'0');$total=$subtotal-$discount+$tax+$shipping;if($total>2000000000||$total<=0)throw new InvalidArgumentException('The document needs a positive total within the supported limit.');
    $until=corporateText($b,'valid_until',10,true);$date=DateTimeImmutable::createFromFormat('!Y-m-d',$until,new DateTimeZone('UTC'));if(!$date||$date->format('Y-m-d')!==$until||$until<gmdate('Y-m-d')||$until>gmdate('Y-m-d',time()+366*86400))throw new InvalidArgumentException('Choose a date within the next year.');
    $data+=['subtotal_cents'=>$subtotal,'discount_cents'=>$discount,'tax_cents'=>$tax,'tax_rate'=>$rate,'shipping_cents'=>$shipping,'total_cents'=>$total,'valid_until'=>$until,'notes'=>corporateText($b,'notes',4000),'terms'=>corporateText($b,'terms',3000,true)];return $data;
}
function corporateExpired(array $d):bool {return $d['kind']==='quote'&&(json_decode($d['body_json'],true)['valid_until']??'0000-00-00')<gmdate('Y-m-d');}
function corporateRow(array $row,bool $staff=false):array {
    if(isset($row['kind'])){$row['expired']=corporateExpired($row);if(!$staff)unset($row['created_by'],$row['issued_by']);}
    $row['body']=json_decode($row['body_json'],true);unset($row['body_json']);return $row;
}
function corporateEvent(PDO $pdo,int $actor,string $action,?int $doc,?int $request,string $reason=''):void {
    $pdo->prepare('INSERT INTO corporate_document_events(document_id,request_id,actor_id,action,reason,created_at) VALUES(?,?,?,?,?,UTC_TIMESTAMP())')->execute([$doc,$request,$actor,$action,$reason]);
}
function corporateInsert(PDO $pdo,int $actor,string $kind,array $data,?int $owner,?int $request,?int $source=null):int {
    $pdo->prepare('INSERT INTO corporate_documents(request_id,user_id,kind,source_document_id,body_json,total_cents,created_by,created_at) VALUES(?,?,?,?,?,?,?,UTC_TIMESTAMP())')->execute([$request,$owner,$kind,$source,json_encode($data),$data['total_cents'],$actor]);
    $id=(int)$pdo->lastInsertId();$number='EC-'.($kind==='quote'?'Q':'INV').'-'.gmdate('Y').'-'.str_pad((string)$id,6,'0',STR_PAD_LEFT);
    $pdo->prepare('UPDATE corporate_documents SET document_number=? WHERE id=?')->execute([$number,$id]);return $id;
}
function corporateMutate(PDO $pdo,int $actor,bool $staff,array $b,array $settings):array {
    $key=$b['operation_key']??'';if(!is_string($key)||!preg_match('/^[a-zA-Z0-9-]{20,64}$/D',$key))throw new InvalidArgumentException('A stable operation key is required.');
    $hash=hash('sha256',json_encode($b));$pdo->beginTransaction();
    try{
        $q=$pdo->prepare('SELECT * FROM corporate_operations WHERE operation_key=? FOR UPDATE');$q->execute([$key]);$old=$q->fetch(PDO::FETCH_ASSOC);
        if($old){if((int)$old['actor_id']!==$actor||!hash_equals($old['request_hash'],$hash))throw new InvalidArgumentException('Retry the original request unchanged.');$result=json_decode($old['result_json'],true);$pdo->commit();return $result;}
        $pdo->prepare('INSERT INTO corporate_operations(operation_key,actor_id,request_hash,created_at) VALUES(?,?,?,UTC_TIMESTAMP())')->execute([$key,$actor,$hash]);
        $action=$b['action']??'';$result=[];
        if(!$staff&&$action==='request'){
            $data=corporateContact($b);$data['requirements']=corporateText($b,'requirements',8000,true);$data['notes']=corporateText($b,'notes',3000);
            $q=$pdo->prepare('SELECT COUNT(*) FROM corporate_requests WHERE user_id=? AND created_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 DAY)');$q->execute([$actor]);if((int)$q->fetchColumn()>=10)throw new InvalidArgumentException('You have reached the daily request limit. Contact support for help.');
            $pdo->prepare('INSERT INTO corporate_requests(user_id,body_json,created_at,updated_at) VALUES(?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP())')->execute([$actor,json_encode($data)]);$id=(int)$pdo->lastInsertId();
            $pdo->prepare("INSERT INTO notifications(user_id,title,message,type,audience,recipient_role) SELECT id,'Corporate quote request',?,'info','staff',role FROM users WHERE role IN ('super','store_manager') AND status='Active'")->execute(['Request #'.$id.' is awaiting review in Quotes & invoices.']);
            corporateEvent($pdo,$actor,'request',null,$id);$result=['request_id'=>$id];
        } elseif($staff&&$action==='save'){
            $data=corporateDraft($b,$settings);$id=empty($b['id'])?null:adminWholeNumber($b['id'],'Document',1);
            if($id){$q=$pdo->prepare('SELECT * FROM corporate_documents WHERE id=? FOR UPDATE');$q->execute([$id]);$doc=$q->fetch(PDO::FETCH_ASSOC);if(!$doc||$doc['state']!=='draft'||(int)$doc['version']!==adminWholeNumber($b['expected_version']??null,'Version',1))throw new InvalidArgumentException('Only the current draft can be edited. Refresh the document.');$pdo->prepare('UPDATE corporate_documents SET body_json=?,total_cents=?,version=version+1 WHERE id=?')->execute([json_encode($data),$data['total_cents'],$id]);}
            else{$request=empty($b['request_id'])?null:adminWholeNumber($b['request_id'],'Request',1);$owner=empty($b['user_id'])?null:adminWholeNumber($b['user_id'],'Customer',1);if($request){$q=$pdo->prepare('SELECT user_id FROM corporate_requests WHERE id=? FOR UPDATE');$q->execute([$request]);$owner=$q->fetchColumn();if(!$owner)throw new InvalidArgumentException('Quote request not found.');$owner=(int)$owner;}elseif($owner){$q=$pdo->prepare("SELECT id FROM users WHERE id=? AND status='Active'");$q->execute([$owner]);if(!$q->fetchColumn())throw new InvalidArgumentException('Customer account not found.');}$kind=$b['kind']??'quote';if(!in_array($kind,['quote','invoice'],true))throw new InvalidArgumentException('Invalid document type.');$id=corporateInsert($pdo,$actor,$kind,$data,$owner,$request);}
            corporateEvent($pdo,$actor,'save_draft',$id,null);$result=['document_id'=>$id];
        } else {
            $id=adminWholeNumber($b['id']??null,'Document',1);$q=$pdo->prepare('SELECT * FROM corporate_documents WHERE id=? FOR UPDATE');$q->execute([$id]);$doc=$q->fetch(PDO::FETCH_ASSOC);
            if(!$doc||(!$staff&&((int)$doc['user_id']!==$actor||$doc['state']==='draft')))throw new InvalidArgumentException('Document not found.');
            if((int)$doc['version']!==adminWholeNumber($b['expected_version']??null,'Version',1))throw new InvalidArgumentException('This document changed. Refresh before continuing.');
            if($staff&&$action==='issue'){
                if(($b['reviewed']??false)!==true)throw new InvalidArgumentException('Review the recipient, items, totals and terms before issuing.');
                if($doc['state']!=='draft'||corporateExpired($doc))throw new InvalidArgumentException('Review an unexpired draft before issuing.');
                $data=json_decode($doc['body_json'],true);if($data['valid_until']<gmdate('Y-m-d'))throw new InvalidArgumentException('Update this draft date before issuing.');$data['issuer']=eh_brand_invoice_block();
                $pdo->prepare("UPDATE corporate_documents SET body_json=?,state='issued',issued_by=?,issued_at=UTC_TIMESTAMP(),version=version+1 WHERE id=?")->execute([json_encode($data),$actor,$id]);
                if($doc['request_id'])$pdo->prepare('UPDATE corporate_requests SET status=?,updated_at=UTC_TIMESTAMP() WHERE id=?')->execute([$doc['kind']==='quote'?'quoted':'invoiced',$doc['request_id']]);
                if($doc['user_id'])$pdo->prepare("INSERT INTO notifications(user_id,title,message,type,audience) VALUES(?,'Corporate document ready',?,'info','customer')")->execute([$doc['user_id'],$doc['document_number'].' is available under Corporate quotes in your store account.']);
            } elseif($staff&&$action==='invoice'){
                if($doc['kind']!=='quote'||!in_array($doc['state'],['issued','accepted'],true)||corporateExpired($doc))throw new InvalidArgumentException('Create an invoice from an issued, unexpired quote.');
                $q=$pdo->prepare('SELECT id FROM corporate_documents WHERE source_document_id=?');$q->execute([$id]);if($q->fetchColumn())throw new InvalidArgumentException('An invoice already exists for this quote. Refresh documents.');
                $data=json_decode($doc['body_json'],true);unset($data['issuer']);$data['valid_until']=gmdate('Y-m-d',time()+14*86400);$data['reference']=$doc['document_number'].($data['reference']?' / '.$data['reference']:'');
                $new=corporateInsert($pdo,$actor,'invoice',$data,$doc['user_id']?(int)$doc['user_id']:null,$doc['request_id']?(int)$doc['request_id']:null,$id);$result=['document_id'=>$new];
            } elseif($staff&&$action==='void'){
                $reason=corporateText($b,'reason',1000,true);if(mb_strlen($reason)<8)throw new InvalidArgumentException('Give a reason of at least 8 characters.');
                $q=$pdo->prepare('SELECT id FROM corporate_documents WHERE source_document_id=?');$q->execute([$id]);
                if(!in_array($doc['state'],['draft','issued'],true)||$q->fetchColumn())throw new InvalidArgumentException('Accepted, invoiced or closed documents cannot be silently voided.');$pdo->prepare("UPDATE corporate_documents SET state='void',version=version+1 WHERE id=?")->execute([$id]);
            } elseif(!$staff&&in_array($action,['accept','decline'],true)){
                if(($b['reviewed']??false)!==true)throw new InvalidArgumentException('Review the items, price and terms before responding.');
                if($doc['kind']!=='quote'||$doc['state']!=='issued'||corporateExpired($doc))throw new InvalidArgumentException('Only a current issued quote can receive your response.');$pdo->prepare('UPDATE corporate_documents SET state=?,responded_at=UTC_TIMESTAMP(),version=version+1 WHERE id=?')->execute([$action==='accept'?'accepted':'declined',$id]);
                $pdo->prepare("INSERT INTO notifications(user_id,title,message,type,audience,recipient_role) SELECT id,'Corporate quote response',?,'info','staff',role FROM users WHERE role IN ('super','store_manager') AND status='Active'")->execute([$doc['document_number'].' was '.($action==='accept'?'accepted':'declined').' by its customer.']);
            } else throw new InvalidArgumentException('This action is not available.');
            corporateEvent($pdo,$actor,$action,$id,$doc['request_id']?(int)$doc['request_id']:null,$action==='void'?$reason:'');$result+=['document_id'=>$id];
        }
        $pdo->prepare('UPDATE corporate_operations SET result_json=? WHERE operation_key=?')->execute([json_encode($result),$key]);$pdo->commit();return $result;
    }catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();throw $e;}
}
