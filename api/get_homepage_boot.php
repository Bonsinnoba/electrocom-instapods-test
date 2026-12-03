<?php
/**
 * get_homepage_boot.php
 * Storefront bootstrap endpoint for homepage-critical data.
 * Returns CSRF token, public site settings, slides, partners, and flash sale banner settings.
 */

require_once __DIR__ . "/../app/cors_middleware.php";
require_once __DIR__ . "/../app/db.php";
require_once __DIR__ . "/../app/cache.php";
require_once __DIR__ . "/../app/brand_settings.php";
require_once __DIR__ . "/../app/security.php";
require_once __DIR__ . "/../app/promotion_settings.php";
require_once __DIR__ . "/../app/homepage_media.php";

header("Content-Type: application/json");
header("Cache-Control: no-store, no-cache, must-revalidate");
header("Pragma: no-cache");
header("Expires: 0");

try {
    $cacheKey = "homepage_boot_media_v1";
    $cacheGroup = "homepage";

    $cached = eh_cache_get($cacheKey, $cacheGroup);
    if ($cached !== false) {
        $responseData = $cached;
    } else {
        // Site settings safe for storefront exposure.
        $allSettings = eh_merged_super_settings();
        $siteSettings = array_intersect_key(
            $allSettings,
            array_flip(eh_storefront_public_setting_keys()),
        );

        $boolKeys = [
            "maintenanceMode",
            "allowRegistration",
            "allowDoorToDoorDelivery",
            "allowCardPayment",
            "flashSaleBannerEnabled",
        ];
        foreach ($boolKeys as $key) {
            if (array_key_exists($key, $siteSettings)) {
                $siteSettings[$key] = filter_var(
                    $siteSettings[$key],
                    FILTER_VALIDATE_BOOLEAN,
                );
            }
        }

        $numKeys = [
            "vatRate",
            "doorToDoorThreshold",
            "defaultItemsPerPage",
            "integrityDiscountThreshold",
            "integrityDiscountPct",
        ];
        foreach ($numKeys as $key) {
            if (array_key_exists($key, $siteSettings)) {
                if (is_numeric($siteSettings[$key])) {
                    $siteSettings[$key] =
                        strpos((string) $siteSettings[$key], ".") !== false
                            ? (float) $siteSettings[$key]
                            : (int) $siteSettings[$key];
                }
            }
        }

        $flashSaleSettings = homepagePromotionSettings($pdo);

        $responseData = [
            "site_settings" => $siteSettings,
            "flash_sale_banner_settings" => $flashSaleSettings ?: null,
        ];

        if ($cached === false) {
            eh_cache_set($cacheKey, $responseData, $cacheGroup, 300);
        }
    }

    // Publication state and order are read live, so an in-flight cache fill cannot resurrect old media.
    $responseData["slides"] = homepagePublicRows($pdo, "hero");
    $responseData["partners"] = homepagePublicRows($pdo, "partners");
    $responseData["csrf_token"] = generateCSRFToken();
    echo json_encode(["success" => true, "data" => $responseData]);
} catch (Exception $e) {
    http_response_code(500);
    echo json_encode([
        "success" => false,
        "message" => "Unable to load homepage content.",
    ]);
}
