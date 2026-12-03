<?php
function reviewImages(PDO $pdo,int $reviewId): array {
    $q=$pdo->prepare('SELECT id FROM product_review_images WHERE review_id=? ORDER BY position,id');$q->execute([$reviewId]);
    return array_map(fn($id)=>['id'=>$id,'url'=>'review_image.php?id='.$id],$q->fetchAll(PDO::FETCH_COLUMN));
}
function prepareReviewImages(mixed $images): array {
    if(!is_array($images)||!array_is_list($images)||count($images)>3)throw new InvalidArgumentException('Attach a maximum of three pictures.');
    $result=[];
    foreach($images as $image){
        if(!is_string($image)||strlen($image)>2900000||!preg_match('~^data:image/(jpeg|png|webp);base64,([A-Za-z0-9+/=\r\n]+)$~D',$image,$m))throw new InvalidArgumentException('Pictures must be JPEG, PNG or WebP images.');
        $bytes=base64_decode($m[2],true);if($bytes===false||strlen($bytes)>2*1024*1024)throw new InvalidArgumentException('Each picture must be at most 2 MB.');
        $info=@getimagesizefromstring($bytes);$mime=(new finfo(FILEINFO_MIME_TYPE))->buffer($bytes);
        if(!$info||!in_array($mime,['image/jpeg','image/png','image/webp'],true)||$info[0]>3000||$info[1]>3000||$info[0]*$info[1]>9000000)throw new InvalidArgumentException('Invalid picture or dimensions above 3000 pixels.');
        if(!function_exists('imagecreatefromstring'))throw new RuntimeException('Picture processing is unavailable.');
        $source=@imagecreatefromstring($bytes);if(!$source)throw new InvalidArgumentException('This picture cannot be decoded.');
        $scale=min(1,1200/max($info[0],$info[1]));$w=max(1,(int)round($info[0]*$scale));$h=max(1,(int)round($info[1]*$scale));
        $clean=imagecreatetruecolor($w,$h);imagefill($clean,0,0,imagecolorallocate($clean,255,255,255));imagecopyresampled($clean,$source,0,0,0,0,$w,$h,$info[0],$info[1]);
        ob_start();imagejpeg($clean,null,85);$result[]=ob_get_clean();imagedestroy($source);imagedestroy($clean);
    }return $result;
}
