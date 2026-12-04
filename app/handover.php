<?php
function handoverKey(): string {return hash('sha256','order-handover:'.($GLOBALS['config']['JWT_SECRET']??throw new RuntimeException('Missing encryption key.')),true);}
function handoverStore(PDO $pdo,int $order,string $code): void {
    $iv=random_bytes(12);$tag='';$encrypted=openssl_encrypt($code,'aes-256-gcm',handoverKey(),OPENSSL_RAW_DATA,$iv,$tag,(string)$order);
    if($encrypted===false)throw new RuntimeException('Unable to protect handover code.');
    $pdo->prepare('DELETE FROM order_handover_codes WHERE order_id=?')->execute([$order]);
    $pdo->prepare('INSERT INTO order_handover_codes(order_id,code_hash,code_cipher,expires_at) VALUES(?,?,?,?)')->execute([$order,password_hash($code,PASSWORD_DEFAULT),base64_encode($iv.$tag.$encrypted),gmdate('Y-m-d H:i:s',time()+172800)]);
}
function handoverReveal(PDO $pdo,int $order): array {
    $q=$pdo->prepare('SELECT * FROM order_handover_codes WHERE order_id=? FOR UPDATE');$q->execute([$order]);$r=$q->fetch(PDO::FETCH_ASSOC);
    if($r&&$r['used_at'])throw new InvalidArgumentException('This handover code has already been used.');
    if(!$r||strtotime($r['expires_at'].' UTC')<=time()){handoverStore($pdo,$order,sprintf('%06d',random_int(0,999999)));$q->execute([$order]);$r=$q->fetch(PDO::FETCH_ASSOC);}
    $raw=base64_decode($r['code_cipher'],true);$code=$raw===false?false:openssl_decrypt(substr($raw,28),'aes-256-gcm',handoverKey(),OPENSSL_RAW_DATA,substr($raw,0,12),substr($raw,12,16),(string)$order);
    if($code===false)throw new RuntimeException('Unable to reveal the protected code.');return ['code'=>$code,'expires_at'=>$r['expires_at']];
}
/** Caller locks the order row. Return failures so the attempt counter can commit. */
function handoverVerify(PDO $pdo,int $order,string $code,int $actor): bool {
    $q=$pdo->prepare('SELECT * FROM order_handover_codes WHERE order_id=? FOR UPDATE');$q->execute([$order]);$r=$q->fetch(PDO::FETCH_ASSOC);
    if(!$r||$r['used_at']||strtotime($r['expires_at'].' UTC')<=time()||($r['blocked_until']&&strtotime($r['blocked_until'].' UTC')>time()))return false;
    if(!preg_match('/^[0-9]{6}$/D',$code)||!password_verify($code,$r['code_hash'])){
        $attempts=$r['blocked_until']&&strtotime($r['blocked_until'].' UTC')<=time()?1:(int)$r['failed_attempts']+1;
        $pdo->prepare('UPDATE order_handover_codes SET failed_attempts=?,blocked_until=? WHERE order_id=?')->execute([$attempts,$attempts>=5?gmdate('Y-m-d H:i:s',time()+900):null,$order]);return false;
    }
    $pdo->prepare('UPDATE order_handover_codes SET used_at=?,verified_by=?,code_cipher=? WHERE order_id=?')->execute([gmdate('Y-m-d H:i:s'),$actor,'',$order]);return true;
}
