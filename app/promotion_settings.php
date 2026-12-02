<?php
/** Defaults also support reading an older installation before migration 041. */
function homepagePromotionSettings(PDO $pdo): array
{
    $settings = $pdo->query('SELECT * FROM flash_sale_banner_settings WHERE id = 1')->fetch(PDO::FETCH_ASSOC) ?: [];
    return array_replace([
        'is_enabled' => 1, 'include_promotion_items' => 1, 'promotion_items_limit' => 5,
        'flash_sale_enabled' => 1,
        'new_arrivals_enabled' => 1, 'new_arrivals_days' => 7,
        'new_arrivals_title' => 'Just Arrived', 'new_arrivals_subtitle' => '{count} new products added this week', 'new_arrivals_cta' => 'Explore New',
        'low_stock_enabled' => 1, 'low_stock_threshold' => 5,
        'low_stock_title' => 'Low Stock Alert', 'low_stock_subtitle' => '{count} items running low', 'low_stock_cta' => 'Shop Now',
        'popular_enabled' => 1, 'popular_title' => 'Trending Now', 'popular_subtitle' => 'Most popular items based on customer purchases', 'popular_cta' => 'View Popular',
        'promotion_enabled' => 1, 'promotion_title' => 'Store offers', 'promotion_subtitle' => '', 'promotion_cta' => 'Explore the shop',
        'flash_sale_title' => 'Limited Time Flash Sale', 'flash_sale_subtitle' => 'Spotlight Deal: {product_name}', 'flash_sale_cta' => 'Shop Deal',
    ], $settings, ['include_promotion_items'=>1, 'new_arrivals_days'=>7, 'low_stock_enabled'=>0, 'low_stock_threshold'=>5, 'promotion_enabled'=>0]);
}

function validatePromotionSettings(array $data): array
{
    $result = [];
    $booleans = ['is_enabled', 'flash_sale_enabled', 'new_arrivals_enabled', 'popular_enabled'];
    $numbers = ['promotion_items_limit' => [1,20]];
    foreach (array_keys($data) as $key) {
        if (!in_array($key, $booleans, true) && !array_key_exists($key, $numbers)) {
            throw new InvalidArgumentException('This promotion setting is managed by the application or the slide editor: ' . $key);
        }
    }
    foreach ($booleans as $key) {
        if (!array_key_exists($key, $data)) continue;
        $value = filter_var($data[$key], FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
        if ($value === null || is_array($data[$key])) throw new InvalidArgumentException('Invalid boolean setting: ' . $key);
        $result[$key] = (int)$value;
    }
    foreach ($numbers as $key => [$minimum, $maximum]) {
        if (!array_key_exists($key, $data)) continue;
        $value = filter_var($data[$key], FILTER_VALIDATE_INT);
        if ($value === false || $value < $minimum || $value > $maximum) throw new InvalidArgumentException("$key must be an integer between $minimum and $maximum.");
        $result[$key] = $value;
    }
    return $result;
}
