<?php
require __DIR__.'/../app/brand_settings.php';
$effective=eh_apply_site_policy(['businessHours'=>'Mon-Sat, 8:30AM - 6:00PM','storeAddress'=>'Accra collection']);
$public=array_intersect_key($effective,array_flip(eh_storefront_public_setting_keys()));
if(($public['businessHours']??null)!==$effective['businessHours']||($public['storeAddress']??null)!==$effective['storeAddress'])throw new RuntimeException('Public business details were dropped.');
if(isset($public['sessionTimeout']))throw new RuntimeException('Private settings leaked.');
echo "PASS business hours/address reach the public whitelist while security settings remain private.\n";
