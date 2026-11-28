# Homepage carousel: admin design handoff

Implemented storefront/backend contract, November 28, 2026. Admin visual work is deferred until the admin redesign.

## Storefront behavior

The homepage has one centered, automatically advancing carousel. It contains up to **X automatic promotional slides in total**, followed by every active saved slide in its configured display order. The default X is 5; allowed values are 1–20. Saved slides are additional and are never counted against X. Existing saved media, links, text positions and custom content blocks remain supported.

Automatic slides use in-stock, active products with images. Enabled groups take turns selecting their highest-ranked unused product, in this order:

1. Discounts: highest currently active discount first. Expired offers are excluded.
2. New arrivals: newest products within the configured day window.
3. Low stock: lowest available stock below the configured threshold.
4. Fast selling: highest units purchased in the last 30 days, with lifetime units as a tie-breaker. Products with no recent sales are excluded.

A product appears only once among automatic slides. Selection continues through the groups until X is reached or eligible products run out. With X=1, the first eligible group wins. The generic store promotion uses one remaining slot if there is room and an eligible image; it links to the shop. Group titles, descriptions and CTA labels use existing saved settings. Product slides open the selected product and show its current sale price.

Sales metrics count units in processing, shipped, delivered and legacy completed orders. Pending and cancelled orders are excluded. Recent units use the order creation date and a rolling 30-day window. These are gross paid-order units, not net figures after returns. The product API provides the metrics; stock is not used as a proxy for popularity.

Turning automatic promotions off leaves saved slides visible. If neither source provides slides, the carousel is hidden. There is no separate flash-sale banner or arbitrary product fallback. Autoplay pauses on hover, keyboard focus and hidden tabs; reduced-motion preferences disable automatic movement.

## Admin controls to design later

Place the controls together in Slider Manager, with two clear sections: **Automatic promotions** and **Saved slides**. Avoid separate banner and carousel editors for the same homepage area.

| Visible control | Backend field / behavior |
| --- | --- |
| Include promotional items | `include_promotion_items` switch; off shows saved slides only |
| Maximum promotional slides | `promotion_items_limit`, integer 1–20, default 5; help: “Total across all enabled groups. Saved slides are added separately.” |
| Discounts | `flash_sale_enabled` switch |
| New arrivals | `new_arrivals_enabled`, `new_arrivals_days` (1–365) |
| Low stock | `low_stock_enabled`, `low_stock_threshold` (1–10000), strictly below threshold |
| Fast selling | `popular_enabled`; explain the 30-day paid-unit ranking |
| Store promotion | `promotion_enabled`; explain that it fills one remaining automatic slot |
| Group copy | Existing `<group>_title`, `<group>_subtitle`, `<group>_cta` fields |

The legacy `is_enabled` field remains an automatic-promotion master switch. The global site setting `flashSaleBannerEnabled=false` also suppresses automatic slides. Display a clear disabled reason if either gate is off; a future UI should consolidate these controls so users do not see conflicting switches. Neither gate hides saved slides. Existing legacy settings saves preserve omitted new fields.

Show saved slides beneath these controls with their current active state and display-order editing. Add a preview of the combined result, distinguishing automatic and saved sources, the actual number selected versus X, and why a group has no eligible products. Reuse the storefront theme and compact controls in the later visual redesign.

Supported description placeholders: `{product_name}`, `{count}`, `{days}`, `{stock}`, `{sold}`, `{discount}`. Count is the eligible product count for that group; sold is recent units for the selected product. Descriptions should make the configured day window explicit when it differs from seven days.

## API and database

- Public read: `GET /api/flash_sale_banner_settings.php`.
- Admin save: `POST /api/flash_sale_banner_settings.php` with a JSON object. Super, store manager and marketing roles may save. Every write requires authorization, including requests without `?admin=true`.
- Homepage boot returns these settings under `flash_sale_banner_settings`.
- New fields are validated and saves invalidate the homepage boot cache. Text limits: CTA 100 characters, other copy 255.
- Apply `api/migrations/041_homepage_promotion_carousel.sql` once to existing databases using the migration runner. Fresh installations already contain the columns and migration record in `api/schema.sql`. Older schemas receive read defaults until migrated, but cannot save the new fields before migration.

No admin visual controls were added in this change. Backend configuration and storefront behavior are ready for that later work.
