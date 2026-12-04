<?php
// Run only against an explicitly named disposable QA database. Never uses the live database.
$name=getenv('CORPORATE_QA_DB');
if(PHP_SAPI!=='cli'||!preg_match('/^electrocom_corporate_qa_[a-f0-9]{8}$/D',(string)$name))throw new RuntimeException('Disposable QA database required.');
function eh_brand_invoice_block():array{return ['name'=>'Synthetic QA issuer'];}
require '/srv/electrocom/app/corporate_documents.php';
$pdo=new PDO('mysql:host=db;dbname='.$name.';charset=utf8mb4',getenv('DB_USER'),getenv('DB_PASS'),[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false]);
$pdo->exec("CREATE TABLE users(id INT PRIMARY KEY,role VARCHAR(32),status VARCHAR(16)); INSERT INTO users VALUES(1,'customer','Active'),(2,'super','Active'); CREATE TABLE notifications(id INT AUTO_INCREMENT PRIMARY KEY,user_id INT,title TEXT,message TEXT,type VARCHAR(24),audience VARCHAR(24),recipient_role VARCHAR(32) NULL)");
$sql=file_get_contents('/srv/electrocom/tools/corporate_documents.sql');$pdo->exec($sql);$pdo->exec($sql);
$run=function($actor,$staff,$body)use($pdo){return corporateMutate($pdo,$actor,$staff,['operation_key'=>bin2hex(random_bytes(16))]+$body,['vatRate'=>10]);};
$check=function($ok){if(!$ok)throw new RuntimeException('Corporate MySQL assertion failed.');};
$contact=['institution'=>'QA Institution','contact'=>'Synthetic Contact','email'=>'qa@example.invalid','address'=>'QA Ghana'];
$req=$run(1,false,$contact+['action'=>'request','requirements'=>'Two components']);
$body=$contact+['action'=>'save','request_id'=>$req['request_id'],'kind'=>'quote','lines'=>[['description'=>'Component','quantity'=>2,'unit_price'=>'100.00']],'discount'=>'10.00','shipping'=>'5.00','terms'=>'Payment before fulfilment','valid_until'=>gmdate('Y-m-d',time()+86400)];
$key=bin2hex(random_bytes(16));$body['operation_key']=$key;$draft=corporateMutate($pdo,2,true,$body,['vatRate'=>10]);$check($draft===corporateMutate($pdo,2,true,$body,['vatRate'=>10]));$id=$draft['document_id'];
$check((int)$pdo->query('SELECT total_cents FROM corporate_documents WHERE id='.$id)->fetchColumn()===21400);
$run(2,true,['action'=>'issue','id'=>$id,'expected_version'=>1,'reviewed'=>true]);
$run(1,false,['action'=>'accept','id'=>$id,'expected_version'=>2,'reviewed'=>true]);
$invoice=$run(2,true,['action'=>'invoice','id'=>$id,'expected_version'=>3]);$check($invoice['document_id']!==$id);
$check((int)$pdo->query('SELECT COUNT(*) FROM corporate_documents')->fetchColumn()===2);
$pdo->exec("CREATE TRIGGER reject_corporate_audit BEFORE INSERT ON corporate_document_events FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Synthetic rollback check'");
$before=(int)$pdo->query('SELECT COUNT(*) FROM corporate_operations')->fetchColumn();
try{$run(2,true,array_diff_key($body,['operation_key'=>1]));throw new RuntimeException('Expected trigger failure');}catch(PDOException $e){$check(str_contains($e->getMessage(),'Synthetic rollback check'));}
$check((int)$pdo->query('SELECT COUNT(*) FROM corporate_documents')->fetchColumn()===2);$check((int)$pdo->query('SELECT COUNT(*) FROM corporate_operations')->fetchColumn()===$before);
echo "PASS MySQL schema repeat, request, immutable retry, issue, accept, invoice clone, transactional audit rollback. Disposable database only.\n";
