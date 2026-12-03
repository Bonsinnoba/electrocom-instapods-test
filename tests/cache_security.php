<?php
require_once __DIR__.'/../app/cache.php';
class CacheWakeupProbe {public function __wakeup(){$GLOBALS['cache_probe_executed']=true;}}
$root=sys_get_temp_dir().'/electrocom-cache-'.bin2hex(random_bytes(8));mkdir($root,0700);
try {
    $cache=new FileCacheBackend($root);
    $cache->set('array',['safe'=>true]);if($cache->get('array')!==['safe'=>true])throw new RuntimeException('Normal cache data changed.');
    $cache->set('object',new CacheWakeupProbe());$cache->get('object');if(!empty($GLOBALS['cache_probe_executed']))throw new RuntimeException('Cache instantiated a PHP object.');
    file_put_contents($root.'/default/truncated.cache','a:broken');if($cache->get('truncated')!==false||$cache->exists('truncated'))throw new RuntimeException('Corrupt cache was accepted.');
    echo "PASS plain cache values, blocked object wakeup, corrupt-cache misses.\n";
} finally {foreach(glob($root.'/default/*')?:[] as $f)unlink($f);rmdir($root.'/default');rmdir($root);}
