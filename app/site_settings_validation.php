<?php
require_once __DIR__ . '/site_settings_schema.php';
require_once __DIR__ . '/site_policy.php';

/** Validate the complete request before any setting is written. */
function eh_validate_site_settings(array $input): array
{
    $schema = eh_site_settings_schema();
    $ranges = [
        'maxLoginAttempts'=>[1,100], 'sessionTimeout'=>[5,10080],
        'lockoutDuration'=>[1,10080], 'passwordMinLength'=>[8,128],
        'apiRateLimit'=>[1,100000], 'vatRate'=>[0,100],
        'integrityDiscountPct'=>[0,100], 'defaultItemsPerPage'=>[1,200],
        'insightsOnlineRevenueMinPct'=>[0,100],
    ];
    $clean = [];
    foreach ($input as $key => $value) {
        if (!is_string($key) || !isset($schema[$key])) {
            throw new InvalidArgumentException('Unknown setting: ' . (string)$key);
        }
        if (!in_array($key, eh_editable_site_settings_keys(), true)) {
            throw new InvalidArgumentException($key . ' is managed in code or its dedicated content editor.');
        }
        [$type] = $schema[$key];
        if ($type === 'boolean') {
            if (!in_array($value, [true, false, 0, 1, '0', '1', 'true', 'false'], true)) {
                throw new InvalidArgumentException($key . ' must be a boolean.');
            }
            $value = filter_var($value, FILTER_VALIDATE_BOOLEAN);
        } elseif ($type === 'integer' || $type === 'float') {
            if (is_bool($value) || !is_numeric($value) || !is_finite((float)$value)) {
                throw new InvalidArgumentException($key . ' must be a finite number.');
            }
            [$min, $max] = $ranges[$key] ?? [0, 1000000000];
            if ((float)$value < $min || (float)$value > $max ||
                ($type === 'integer' && floor((float)$value) !== (float)$value)) {
                throw new InvalidArgumentException($key . ' has an invalid range or precision.');
            }
            $value = $type === 'integer' ? (int)$value : (float)$value;
        } else {
            if (!is_string($value) || strlen($value) > 4000 || strpos($value, "\0") !== false) {
                throw new InvalidArgumentException($key . ' must be text of at most 4000 bytes.');
            }
            if (in_array($key, ['siteEmail', 'lowStockAlertEmail'], true) && $value !== '' && !filter_var($value, FILTER_VALIDATE_EMAIL)) {
                throw new InvalidArgumentException($key . ' must be an email address.');
            }
            if (in_array($key, ['primaryColor','accentColor','headerBg','buttonPrimaryHover','buttonSecondaryHover','buttonAccentHover','linkHover','cardHover'], true) &&
                !preg_match('/^#[a-f0-9]{3}([a-f0-9]{3})?$/i', $value)) {
                throw new InvalidArgumentException($key . ' must be a hex colour.');
            }
            if (in_array($key, ['siteLogoUrl','faviconUrl','heroCTAUrl','socialInstagram','socialTwitter','socialFacebook','socialTikTok','socialYoutube'], true) && $value !== '') {
                // Allow local paths and HTTPS/HTTP links, never executable schemes or protocol-relative URLs.
                if (preg_match('/[\\\\\x00-\x20]/', $value) || str_starts_with($value, '//') ||
                    (preg_match('/^[a-z][a-z0-9+.-]*:/i', $value) &&
                     (!filter_var($value, FILTER_VALIDATE_URL) || !in_array(strtolower(parse_url($value, PHP_URL_SCHEME) ?? ''), ['http','https'], true)))) {
                    throw new InvalidArgumentException($key . ' must be a local path or HTTP(S) URL.');
                }
            }
        }
        $clean[$key] = $value;
    }
    return $clean;
}
