<?php
/** Versioned brand and server policy. Database settings cannot override these values. */
function eh_fixed_site_settings(): array
{
    $verification = getenv('REQUIRE_EMAIL_VERIFICATION');
    return [
        'siteName'=>'ElectroCom', 'siteLogoUrl'=>'brand_asset.php?v=1',
        'faviconUrl'=>'brand_asset.php?v=1',
        'primaryColor'=>'#356b8f', 'accentColor'=>'#b87830', 'headerBg'=>'#14293d',
        'fontFamily'=>'Inter', 'selectedTheme'=>'electrocom',
        'buttonPrimaryHover'=>'#285472', 'buttonSecondaryHover'=>'#475569',
        'buttonAccentHover'=>'#956126', 'linkHover'=>'#285472', 'cardHover'=>'#f4f6f8',
        'defaultItemsPerPage'=>12, 'homepageSectionTitle'=>'Product catalog', 'homepageFeaturedCategory'=>'',
        'maxLoginAttempts'=>5, 'sessionTimeout'=>120, 'lockoutDuration'=>60,
        'passwordMinLength'=>8, 'loginRateLimit'=>10, 'registrationRateLimit'=>4,
        // Preserve verification as the default; only deployment configuration can change it.
        'requireEmailVerification'=>filter_var($verification === false ? 'true' : $verification, FILTER_VALIDATE_BOOLEAN),
        'apiRateLimit'=>max(1, min(100000, (int)(getenv('API_RATE_LIMIT') ?: 60))),
        'debugMode'=>filter_var(getenv('APP_DEBUG') ?: 'false', FILTER_VALIDATE_BOOLEAN),
        'insightsShipWarnHours'=>24, 'insightsShipCriticalHours'=>48,
        'insightsLowStockWarnCount'=>5, 'insightsLowStockCriticalCount'=>12,
        'insightsOnlineRevenueMinPct'=>35, 'insightsRepeatOrderMin'=>1.2,
        'insightsWeightShip'=>35, 'insightsWeightStock'=>25,
        'insightsWeightOnline'=>20, 'insightsWeightRepeat'=>20,
    ];
}

/** Business settings that can be changed by a super administrator. */
function eh_editable_site_settings_keys(): array
{
    return [
        'siteEmail','phone1','phone2','whatsapp','siteTagline','metaDescription',
        'storeAddress','businessHours','socialInstagram','socialTwitter','socialFacebook','socialTikTok','socialYoutube',
        'vatRate','allowRegistration','allowCardPayment','integrityDiscountThreshold','integrityDiscountPct',
        'allowDoorToDoorDelivery','doorToDoorThreshold','orderReceiptFooterNote','maintenanceMode',
    ];
}

/** Retained read-only while older homepage records are migrated through the content editor. */
function eh_legacy_content_settings_keys(): array
{
    return ['heroBannerTagline','heroBannerSubtext','heroCTAText','heroCTAUrl','homepageSectionTitle','homepageFeaturedCategory'];
}

function eh_apply_site_policy(array $stored): array
{
    $retained = array_flip(array_merge(eh_editable_site_settings_keys(), eh_legacy_content_settings_keys()));
    return array_replace(array_intersect_key($stored, $retained), eh_fixed_site_settings());
}
