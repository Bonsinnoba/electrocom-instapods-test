<?php
require __DIR__ . '/../app/site_settings_validation.php';
function expectInvalid(array $input): void {
    try { eh_validate_site_settings($input); } catch (InvalidArgumentException $e) { return; }
    throw new RuntimeException('Expected invalid settings: ' . json_encode($input));
}
$source=file_get_contents(__DIR__.'/../app/brand_settings.php');
preg_match_all("/\\['(\\w+)', '([^'\\n]*)', '(integer|float|boolean|string)', '\\w+', (?:TRUE|FALSE)\\]/",$source,$rows,PREG_SET_ORDER);
$defaults=[];foreach($rows as $row)$defaults[$row[1]]=$row[2];
$editable=array_intersect_key($defaults,array_flip(eh_editable_site_settings_keys()));
$clean=eh_validate_site_settings($editable);
if(count($clean)!==22||!is_bool($clean['allowCardPayment'])||!is_float($clean['vatRate']))throw new RuntimeException('Business defaults were not normalized.');
foreach(array_diff_key(eh_site_settings_schema(),array_flip(eh_editable_site_settings_keys())) as $key=>$rule)expectInvalid([$key=>$defaults[$key]??true]);
foreach([['vatRate'=>-1],['vatRate'=>101],['vatRate'=>[]],['allowCardPayment'=>'yes'],['unexpectedSetting'=>true],['siteEmail'=>'invalid'],['socialInstagram'=>'javascript:alert(1)'],['socialInstagram'=>'//evil.test'],['siteTagline'=>str_repeat('a',4001)]] as $input)expectInvalid($input);
eh_validate_site_settings(['socialInstagram'=>'https://instagram.com/store','vatRate'=>'12.5','allowRegistration'=>'false']);
putenv('SITE_NAME=Forged environment name');
$effective=eh_apply_site_policy(['siteName'=>'Forged name','primaryColor'=>'#ff0000','passwordMinLength'=>1,'sessionTimeout'=>0,'insightsWeightShip'=>999,'twoFactorAdmin'=>true,'backupFrequency'=>'hourly','vatRate'=>15,'siteEmail'=>'store@example.test']);
foreach(eh_fixed_site_settings() as $key=>$value)if($effective[$key]!==$value)throw new RuntimeException('Policy override failed: '.$key);
if(isset($effective['twoFactorAdmin'])||isset($effective['backupFrequency'])||$effective['vatRate']!==15)throw new RuntimeException('Retired settings leaked or business setting was lost.');
echo "PASS 22 editable business settings; all fixed/retired writes rejected; server policy overrides legacy database/environment branding; unsafe inputs rejected.\n";
