<?php
require __DIR__ . '/../app/site_settings_validation.php';
function expectInvalid(array $input): void {
    try { eh_validate_site_settings($input); } catch (InvalidArgumentException $e) { return; }
    throw new RuntimeException('Expected invalid settings: ' . json_encode($input));
}
// Every seeded default must remain saveable by the existing full-object admin form.
$source = file_get_contents(__DIR__ . '/../app/brand_settings.php');
preg_match_all("/\\['(\\w+)', '([^'\\n]*)', '(integer|float|boolean|string)', '\\w+', (?:TRUE|FALSE)\\]/", $source, $rows, PREG_SET_ORDER);
$defaults = [];
foreach ($rows as $row) { $defaults[$row[1]] = $row[2]; }
$clean = eh_validate_site_settings($defaults);
if (count($clean) < 60 || !is_bool($clean['allowCardPayment']) || !is_int($clean['passwordMinLength'])) {
    throw new RuntimeException('Default settings were not normalized correctly.');
}
foreach ([['vatRate'=>-1], ['vatRate'=>101], ['vatRate'=>[]], ['defaultItemsPerPage'=>1.5],
 ['passwordMinLength'=>0], ['allowCardPayment'=>'yes'], ['apiRateLimit'=>true],
 ['unexpectedSetting'=>true], ['siteName'=>[]], ['siteEmail'=>'invalid'],
 ['primaryColor'=>'red'], ['heroCTAUrl'=>'javascript:alert(1)'],
 ['heroCTAUrl'=>'//evil.test'], ['siteLogoUrl'=>'data:text/html,test'],
 ['heroCTAUrl'=>"https://example.test\\x"], ['siteName'=>str_repeat('a',4001)]] as $input) { expectInvalid($input); }
foreach (['/shop','uploads/logo.png','https://example.test/shop?x=1'] as $url) {
    eh_validate_site_settings(['heroCTAUrl'=>$url]);
}
echo "PASS all seeded defaults; typed normalization; unknown keys, unsafe URLs, invalid ranges and malformed values rejected.\n";
