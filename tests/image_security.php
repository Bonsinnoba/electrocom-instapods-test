<?php
require_once __DIR__.'/../app/image_optimizer.php';
function ensure(bool $ok,string $message): void {if(!$ok)throw new RuntimeException($message);}
$root=sys_get_temp_dir().'/electrocom-image-'.bin2hex(random_bytes(8));mkdir($root,0700);
try {
    $source=imagecreatetruecolor(2400,1600);
    for($y=0;$y<1600;$y++)imageline($source,0,$y,2399,$y,imagecolorallocate($source,$y%256,($y*7)%256,($y*13)%256));
    ob_start();imagepng($source,null,1);$png=ob_get_clean();imagedestroy($source);
    $clean=optimizeRasterBytes($png,256);$info=getimagesizefromstring($clean['bytes']);
    ensure($info[0]===256 && $info[1]===171,'Profile output must have bounded dimensions');
    ensure($info['mime']==='image/webp','Output must be re-encoded WebP');
    ensure(strlen($clean['bytes'])<strlen($png)/10,'Large source should shrink substantially');
    $rgba=imagecreatetruecolor(32,32);imagealphablending($rgba,false);imagesavealpha($rgba,true);imagefill($rgba,0,0,imagecolorallocatealpha($rgba,0,0,0,127));ob_start();imagepng($rgba);$transparent=ob_get_clean();imagedestroy($rgba);
    $alpha=imagecreatefromstring(optimizeRasterBytes($transparent)['bytes']);ensure(((imagecolorat($alpha,0,0)>>24)&127)>100,'Transparent product background must survive');imagedestroy($alpha);
    $palette=imagecreate(32,32);$clear=imagecolorallocate($palette,0,0,0);imagecolortransparent($palette,$clear);ob_start();imagepng($palette);$indexed=ob_get_clean();imagedestroy($palette);
    ensure(getimagesizefromstring(optimizeRasterBytes($indexed)['bytes'])['mime']==='image/webp','Indexed PNG must encode as WebP');
    // Oversized IHDR is rejected before any decompression allocation.
    $oversized=substr_replace($png,pack('NN',8000,8000),16,8);
    foreach([$oversized,'<?php echo "payload"; ?>',substr($png,0,40)] as $invalid){$rejected=false;try{optimizeRasterBytes($invalid);}catch(InvalidArgumentException $e){$rejected=true;}ensure($rejected,'Invalid or oversized image must be rejected');}
    file_put_contents($root.'/source.png',$png);ensure((new ImageOptimizer())->optimize($root.'/source.png',$root.'/new.jpg'),'File optimizer must work');ensure(ImageOptimizer::getOptimizedPath($root.'/new.jpg')===$root.'/new.webp','Converted path must resolve even when original destination was never written');
    echo json_encode(['status'=>'pass','source_bytes'=>strlen($png),'compressed_bytes'=>strlen($clean['bytes']),'profile_dimensions'=>[$info[0],$info[1]],'checks'=>['compression','alpha','pixel allocation bound','invalid raster','converted output path']]);
} finally {foreach(glob($root.'/*')?:[] as $file)unlink($file);rmdir($root);}
