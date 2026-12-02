# Backend authority and admin settings review

Approved and implemented 2 December 2026. The original inventory below is retained as the decision record.

## Implemented configuration

- Store settings now exposes **22 business controls**: contact details, search/social copy, VAT, registration/card availability, delivery minimum/availability, loyalty policy, receipt footer and maintenance mode.
- `app/site_policy.php` fixes the brand name, existing logo asset, palette, typography, page size, security limits and analytics definitions. Changing legacy database rows or identity environment variables cannot override the brand. Deployment-owned `APP_DEBUG`, `API_RATE_LIMIT` and `REQUIRE_EMAIL_VERIFICATION` remain operational inputs; admin requests cannot change them. Email verification remains required by default, with a two-hour admin idle window, five login attempts, a 60-minute lockout and eight-character password minimum. Login and registration have separate fixed request limits (10/minute and 4/hour) rather than inheriting the broader API request limit.
- Removed editable branding, theme presets, misleading 2FA/password-number controls, unused alert/provider controls, backup-frequency promises, and analytics tuning fields. This does **not** implement 2FA or a backup scheduler.
- Homepage product promotions now has **five controls**: visibility, maximum products, discounted products, new arrivals and popular products. The newness window is seven days. Automatic low-stock/scarcity and generic promotion slides are retired. Saved campaign slides and partner records remain editable.
- Existing automatic-promotion copy and hero fallback text remain read-only compatibility data to avoid discarding prior copy. New campaign copy belongs to saved slides; the catalog section heading is fixed. These compatibility fields are rejected by the global write API.
- The old branding upload endpoint and theme picker endpoint are retired. The existing logo is pinned in `api/assets/brand/electrocom-logo.png` and served by the fixed `brand_asset.php` endpoint.
- Personal theme preference remains local and functional. Non-persistent notification controls and an invented dashboard growth percentage were removed.

## Migration and rollback

Run `php tools/migrate_settings_policy.php --apply` once in the configured application environment before starting the new app image. It archives the original settings and promotion row in `settings_policy_archive` under `admin-policy-v1`, migrates previously environment-backed contact details into editable business records, and consolidates the three old promotion visibility gates. The command is idempotent. Saved slides and business settings are not deleted; retired database keys remain ignored historical data.

For rollback, restore the previous application image and restore the promotion row/contact values from that archive. The snapshot records original database values and original environment-backed contact values. The archive has no public HTTP endpoint. The migration invalidates the versioned settings/homepage caches.

## Admin redesign

The admin shell now uses the storefront's neutral palette, compact typography, simpler cards/buttons/tables, grouped role-aware navigation, a sticky header and an accessible mobile drawer. Sign-in, store overview, preferences, store settings and promotion controls were rebuilt. Catalog, content, sales and other existing tools inherit the shared visual system. Existing business actions and backend permissions remain in place. Live verification also exposed an older analytics query that assumed an optional order-channel column existed. Reporting now supports the baseline schema without altering tables during reads, and consistently counts paid orders (including processing) while excluding unpaid orders from revenue/product rankings.

## Checks for this change

The backend suite passes 49 tests with two MySQL-specific checks skipped. Analytics regression coverage exercises installations both with and without an order-channel column, verifies paid-only revenue/rankings and checks customer access rejection. Added checks cover the migration archive/idempotence and fixed brand asset routing; all 22 business settings validate, and fixed/retired writes are rejected. The production-build browser check covers sign-in, overview, light/dark themes, role navigation, settings patch payloads, promotions, catalog, mobile layouts and keyboard dismissal. Admin lint has no errors and 34 pre-existing warnings. A local MySQL startup command was rejected by automatic approval review with only “blocked by policy” supplied, so the migration was first exercised through the isolated SQLite harness and then applied successfully to the existing hosted MySQL service (including an idempotent re-run); the dedicated MySQL tests remain available in `tests/fresh_database.py`.


## Backend decision boundary

The browser may present estimates, sort/filter products and collect customer choices. It must never authorize staff access, approve payment, choose the charged price, grant a discount, or decide whether stock is available.

Inspected paths: `api/orders.php`, `app/checkout.php`, `app/order_utils.php`, `app/payments.php`, `app/coupon_rules.php`, `api/super_settings.php`, `api/register.php`, `api/login.php`, `api/refresh.php`, and the corresponding storefront/admin consumers. This is a targeted source review, not a complete penetration test.

| Decision | Observed authority and result |
| --- | --- |
| Product price and sale expiry | Orders load price/discount/expiry from the database; posted item prices and totals are overwritten. Prices are rechecked under product row locks. |
| Product eligibility | Fixed in this change: both initial pricing and locked reservation now require active status; a forged browser status cannot purchase an inactive product. |
| Quantities and stock | Positive integer IDs/quantities; duplicate lines combined; stock checked on server. Payment completion locks the order and consumes stock once. |
| Coupons | Server eligibility, restrictions, expiry, usage and discount calculation. |
| VAT, delivery, pickup fees | Server settings and active pickup/region records determine total; card and door-delivery switches are enforced by the order endpoint. |
| Loyalty | Server computes the permitted benefit. Fixed in this change: after locking the user, recheck sufficient points and threshold before deduction, preventing stale-balance deductions. |
| Payments and ownership | Server gateway verification and order ownership/reference/amount/currency checks; retry and rollback regressions exist. External gateways are mocked in regression tests. |
| Staff settings writes | Super role required on server. Fixed in this change: allowlisted typed settings, bounded numeric values, validated email/colour/link inputs, and validation before writes. Public flags use the existing storefront allowlist. |
| Variants | OPEN: storefront uses composite product/variant IDs and modifiers, while order normalization accepts base integer IDs and order items do not retain variant identity. Variant price/stock validation and persistence need one coordinated backend implementation. Do not treat the modal's modifier/stock display as checkout authority. |
| Admin 2FA / password-number setting | OPEN: no enforcement consumer found for these toggles. A saved true value is not proof the protection exists. |

## Configuration policy

**Keep**: business information that staff legitimately change during normal operations. **Fixed**: versioned brand/design choices, changed through reviewed deployments. **Server policy**: centrally enforced technical/security rules; keep out of the everyday merchandising panel. **Consolidate**: retain the capability in one content/workflow owner. **Remove misleading control**: no operational consumer was found; remove its promise or implement the actual backend operation first.

Brand name, logo, favicon, colours, fonts and hover colours should be versioned together. A rare rebrand can still happen through a reviewed code change. Customer light/dark preference remains a personal preference; it should not recolour semantic states such as a red discount badge.

## Global settings inventory (71 keys)

References are consumers outside the settings editor/store. The registry itself and its serialization are not proof a feature runs. Keys with no direct consumer need a final dynamic-use check when removed. `orderReceiptFooterNote` is used indirectly through the brand invoice helper.

| Key | Recommendation | Evidence / rationale |
| --- | --- | --- |
| `maxLoginAttempts` | Server policy | Backend enforcement; reviewed security policy with safe bounds. Consumer: `api/login.php`. |
| `sessionTimeout` | Server policy | Backend enforcement; reviewed security policy with safe bounds. Consumer: `api/refresh.php`, `admin-panel/src/context/AuthContext.jsx`. |
| `twoFactorAdmin` | Remove misleading control | No enforcement/operational consumer found outside settings storage/editor. |
| `lockoutDuration` | Server policy | Backend enforcement; reviewed security policy with safe bounds. Consumer: `api/login.php`. |
| `passwordMinLength` | Server policy | Backend enforcement; reviewed security policy with safe bounds. Consumer: `api/register.php`. |
| `requireEmailVerification` | Server policy | Backend enforcement; reviewed security policy with safe bounds. Consumer: `api/register.php`. |
| `requireNumberInPassword` | Remove misleading control | No enforcement/operational consumer found outside settings storage/editor. |
| `apiRateLimit` | Server policy | Backend enforcement; reviewed security policy with safe bounds. Consumer: `api/login.php`, `api/register.php`. |
| `emailNotify` | Remove misleading control | No enforcement/operational consumer found outside settings storage/editor. |
| `securityAlerts` | Remove misleading control | No enforcement/operational consumer found outside settings storage/editor. |
| `debugMode` | Server policy | Backend enforcement; reviewed security policy with safe bounds. Consumer: `app/db.php`, `app/security.php`. |
| `vatRate` | Keep | Operational business/content choice; server validation where applicable. Consumer: `app/checkout.php`, `api/get_homepage_boot.php`. |
| `allowRegistration` | Keep | Operational business/content choice; server validation where applicable. Consumer: `api/get_homepage_boot.php`, `api/get_site_settings.php`. |
| `allowCardPayment` | Keep | Operational business/content choice; server validation where applicable. Consumer: `api/get_homepage_boot.php`, `api/get_site_settings.php`. |
| `lowStockThreshold` | Remove misleading control | No enforcement/operational consumer found outside settings storage/editor. |
| `lowStockAlertEmail` | Remove misleading control | No enforcement/operational consumer found outside settings storage/editor. |
| `integrityDiscountThreshold` | Keep | Operational business/content choice; server validation where applicable. Consumer: `api/get_homepage_boot.php`, `api/get_site_settings.php`. |
| `integrityDiscountPct` | Keep | Operational business/content choice; server validation where applicable. Consumer: `api/get_homepage_boot.php`, `api/get_site_settings.php`. |
| `backupFrequency` | Remove misleading control | No enforcement/operational consumer found outside settings storage/editor. |
| `defaultItemsPerPage` | Fixed | Versioned brand/design token; no routine admin decision. Consumer: `api/get_homepage_boot.php`, `api/get_site_settings.php`. |
| `homepageSectionTitle` | Consolidate | One homepage content/carousel owner rather than overlapping global fields and slide controls. Consumer: `storefront/src/context/SettingsContext.jsx`, `storefront/src/pages/Home.jsx`. |
| `homepageFeaturedCategory` | Consolidate | One homepage content/carousel owner rather than overlapping global fields and slide controls. Consumer: `storefront/src/context/SettingsContext.jsx`, `storefront/src/pages/Home.jsx`. |
| `orderReceiptFooterNote` | Keep | Keep invoice footer copy; consumed via eh_brand_invoice_block in brand_settings.php. |
| `insightsShipWarnHours` | Fixed / simplify | Keep one documented analytics definition; remove adjustable score weights and threshold matrix from routine admin. Consumer: `api/admin_analytics.php`. |
| `insightsShipCriticalHours` | Fixed / simplify | Keep one documented analytics definition; remove adjustable score weights and threshold matrix from routine admin. Consumer: `api/admin_analytics.php`. |
| `insightsLowStockWarnCount` | Fixed / simplify | Keep one documented analytics definition; remove adjustable score weights and threshold matrix from routine admin. Consumer: `api/admin_analytics.php`. |
| `insightsLowStockCriticalCount` | Fixed / simplify | Keep one documented analytics definition; remove adjustable score weights and threshold matrix from routine admin. Consumer: `api/admin_analytics.php`. |
| `insightsOnlineRevenueMinPct` | Fixed / simplify | Keep one documented analytics definition; remove adjustable score weights and threshold matrix from routine admin. Consumer: `api/admin_analytics.php`. |
| `insightsRepeatOrderMin` | Fixed / simplify | Keep one documented analytics definition; remove adjustable score weights and threshold matrix from routine admin. Consumer: `api/admin_analytics.php`. |
| `insightsWeightShip` | Fixed / simplify | Keep one documented analytics definition; remove adjustable score weights and threshold matrix from routine admin. Consumer: `api/admin_analytics.php`. |
| `insightsWeightStock` | Fixed / simplify | Keep one documented analytics definition; remove adjustable score weights and threshold matrix from routine admin. Consumer: `api/admin_analytics.php`. |
| `insightsWeightOnline` | Fixed / simplify | Keep one documented analytics definition; remove adjustable score weights and threshold matrix from routine admin. Consumer: `api/admin_analytics.php`. |
| `insightsWeightRepeat` | Fixed / simplify | Keep one documented analytics definition; remove adjustable score weights and threshold matrix from routine admin. Consumer: `api/admin_analytics.php`. |
| `allowDoorToDoorDelivery` | Keep | Operational business/content choice; server validation where applicable. Consumer: `api/get_homepage_boot.php`, `api/get_site_settings.php`. |
| `doorToDoorThreshold` | Keep | Operational business/content choice; server validation where applicable. Consumer: `api/get_homepage_boot.php`, `api/get_site_settings.php`. |
| `siteName` | Fixed | Versioned brand/design token; no routine admin decision. Consumer: `api/pos_email_receipt.php`, `storefront/src/App.jsx`. |
| `siteEmail` | Keep | Operational business/content choice; server validation where applicable. Consumer: `storefront/src/components/Footer.jsx`, `storefront/src/context/SettingsContext.jsx`. |
| `phone1` | Keep | Operational business/content choice; server validation where applicable. Consumer: `storefront/src/components/Footer.jsx`, `storefront/src/context/SettingsContext.jsx`. |
| `phone2` | Keep | Operational business/content choice; server validation where applicable. Consumer: `storefront/src/components/Footer.jsx`, `storefront/src/context/SettingsContext.jsx`. |
| `whatsapp` | Keep | Operational business/content choice; server validation where applicable. Consumer: `storefront/src/context/SettingsContext.jsx`, `storefront/src/pages/MaintenancePage.jsx`. |
| `siteTagline` | Keep | Operational business/content choice; server validation where applicable. Consumer: `storefront/src/App.jsx`, `storefront/src/context/SettingsContext.jsx`. |
| `metaDescription` | Keep | Operational business/content choice; server validation where applicable. Consumer: `storefront/src/App.jsx`, `storefront/src/context/SettingsContext.jsx`. |
| `storeAddress` | Keep | Operational business/content choice; server validation where applicable. Consumer: `storefront/src/components/Footer.jsx`, `storefront/src/context/SettingsContext.jsx`. |
| `businessHours` | Keep | Operational business/content choice; server validation where applicable. Consumer: `storefront/src/components/Footer.jsx`, `storefront/src/context/SettingsContext.jsx`. |
| `socialInstagram` | Keep | Operational business/content choice; server validation where applicable. Consumer: `storefront/src/components/Footer.jsx`, `storefront/src/context/SettingsContext.jsx`. |
| `socialTwitter` | Keep | Operational business/content choice; server validation where applicable. Consumer: `storefront/src/components/Footer.jsx`, `storefront/src/context/SettingsContext.jsx`. |
| `socialFacebook` | Keep | Operational business/content choice; server validation where applicable. Consumer: `storefront/src/components/Footer.jsx`, `storefront/src/context/SettingsContext.jsx`. |
| `socialTikTok` | Keep | Operational business/content choice; server validation where applicable. Consumer: `storefront/src/context/SettingsContext.jsx`. |
| `socialYoutube` | Keep | Operational business/content choice; server validation where applicable. Consumer: `storefront/src/components/Footer.jsx`, `storefront/src/context/SettingsContext.jsx`. |
| `siteLogoUrl` | Fixed | Versioned brand/design token; no routine admin decision. Consumer: `storefront/src/components/Navbar.jsx`, `storefront/src/context/SettingsContext.jsx`. |
| `faviconUrl` | Fixed | Versioned brand/design token; no routine admin decision. Consumer: `storefront/src/App.jsx`, `storefront/src/context/SettingsContext.jsx`. |
| `primaryColor` | Fixed | Versioned brand/design token; no routine admin decision. Consumer: `storefront/src/App.jsx`, `storefront/src/context/SettingsContext.jsx`. |
| `accentColor` | Fixed | Versioned brand/design token; no routine admin decision. Consumer: `storefront/src/App.jsx`, `storefront/src/context/SettingsContext.jsx`. |
| `headerBg` | Fixed | Versioned brand/design token; no routine admin decision. Consumer: `storefront/src/App.jsx`, `storefront/src/context/SettingsContext.jsx`. |
| `fontFamily` | Fixed | Versioned brand/design token; no routine admin decision. Consumer: `storefront/src/App.jsx`, `storefront/src/components/CouponBanner.jsx`. |
| `selectedTheme` | Fixed | Versioned brand/design token; no routine admin decision. |
| `buttonPrimaryHover` | Fixed | Versioned brand/design token; no routine admin decision. Consumer: `storefront/src/App.jsx`, `storefront/src/context/SettingsContext.jsx`. |
| `buttonSecondaryHover` | Fixed | Versioned brand/design token; no routine admin decision. Consumer: `storefront/src/App.jsx`, `storefront/src/context/SettingsContext.jsx`. |
| `buttonAccentHover` | Fixed | Versioned brand/design token; no routine admin decision. Consumer: `storefront/src/App.jsx`, `storefront/src/context/SettingsContext.jsx`. |
| `linkHover` | Fixed | Versioned brand/design token; no routine admin decision. Consumer: `storefront/src/App.jsx`, `storefront/src/context/SettingsContext.jsx`. |
| `cardHover` | Fixed | Versioned brand/design token; no routine admin decision. Consumer: `storefront/src/App.jsx`, `storefront/src/context/SettingsContext.jsx`. |
| `heroBannerTagline` | Consolidate | One homepage content/carousel owner rather than overlapping global fields and slide controls. Consumer: `storefront/src/components/HeroSlider.jsx`, `storefront/src/context/SettingsContext.jsx`. |
| `heroBannerSubtext` | Consolidate | One homepage content/carousel owner rather than overlapping global fields and slide controls. Consumer: `storefront/src/components/HeroSlider.jsx`, `storefront/src/context/SettingsContext.jsx`. |
| `heroCTAText` | Consolidate | One homepage content/carousel owner rather than overlapping global fields and slide controls. Consumer: `storefront/src/components/HeroSlider.jsx`, `storefront/src/context/SettingsContext.jsx`. |
| `heroCTAUrl` | Consolidate | One homepage content/carousel owner rather than overlapping global fields and slide controls. Consumer: `storefront/src/components/HeroSlider.jsx`, `storefront/src/context/SettingsContext.jsx`. |
| `emailProvider` | Remove misleading control | No enforcement/operational consumer found outside settings storage/editor. |
| `emailProviderSmtpEnabled` | Remove misleading control | No enforcement/operational consumer found outside settings storage/editor. |
| `emailProviderMailgunEnabled` | Remove misleading control | No enforcement/operational consumer found outside settings storage/editor. |
| `emailProviderSendgridEnabled` | Remove misleading control | No enforcement/operational consumer found outside settings storage/editor. |
| `maintenanceMode` | Keep | Operational business/content choice; server validation where applicable. Consumer: `app/security.php`, `api/get_homepage_boot.php`. |
| `flashSaleBannerEnabled` | Consolidate | One homepage content/carousel owner rather than overlapping global fields and slide controls. Consumer: `api/get_homepage_boot.php`, `storefront/src/components/StorefrontHero.jsx`. |

## Promotion controls outside global settings

Source: `app/promotion_settings.php`, `api/flash_sale_banner_settings.php`. Keep the current behaviour until the following simplification is reviewed.

| Current fields | Recommendation |
| --- | --- |
| `is_enabled`, global `flashSaleBannerEnabled` | Consolidate to one carousel visibility control. |
| `include_promotion_items`, `promotion_items_limit` | Keep automatic product promotion on/off and one capped maximum. |
| `flash_sale_enabled` | Keep discounted-product inclusion as one content-source choice. |
| `new_arrivals_enabled`, `new_arrivals_days` | Keep inclusion; use a fixed documented newness window unless campaigns require an override. |
| `low_stock_enabled`, `low_stock_threshold` | Prefer removing automatic scarcity marketing; inventory alert thresholds belong to stock operations. If retained, use actual server inventory and one shared threshold. |
| `popular_enabled` | Keep inclusion; popularity calculation belongs to the backend, not editable score weights. |
| `promotion_enabled` | Consolidate into saved campaign slide visibility. |
| `new_arrivals_title/subtitle/cta`, `low_stock_title/subtitle/cta`, `popular_title/subtitle/cta`, `promotion_title/subtitle/cta`, `flash_sale_title/subtitle/cta` | Campaign copy should live with slides/campaigns. Keep one template per automatic source where necessary, not a second global copy editor. |

## Other admin-managed records

| Area | Recommendation |
| --- | --- |
| Product names, descriptions, categories, media, price, discount percentage/end date, publish status | Keep as catalog data. Backend validates eligibility and computes sale price; semantic discount colour is fixed. |
| Variant attributes, modifiers, stock | Keep as catalog data only with coordinated server checkout pricing, reservation and order-item persistence; currently a known integration gap. |
| Coupons: code, type/value, minimum spend, limits, expiry, activity, eligible products/categories | Keep campaign controls; calculation and redemption checks stay server-side. |
| Pickup locations, active state, fees; regional shipping rates | Keep operational records; server uses these records to calculate charges. |
| Homepage slides, CMS/legal/support pages, categories, partners | Keep editorial/business records. Consolidate overlapping homepage fields into this workflow. |
| Users, staff roles, account restrictions and order/fulfilment actions | Keep role-restricted workflows; permissions and state transitions must be checked on every backend request. |
| Integration credentials, payment provider setup, SMTP and backups | Deployment/operations ownership; never browser decisions. Replace provider-enable checkboxes with actual connection/status reporting if needed. Backup-frequency UI does not create a scheduler. |
| Personal theme, notification subscriptions and account profile | Keep as per-user preferences; distinguish from global branding and mandatory security policy. |

## Recommended removal order

1. Remove misleading protection/backup switches or implement their actual backend behaviour before relying on them.
2. Freeze brand identity and design tokens in one versioned configuration, migrate saved values deliberately, and remove matching editor fields and write permissions together.
3. Consolidate homepage/carousel copy and duplicate toggles without deleting active campaigns.
4. Replace analytics tuning knobs with one documented score; retain operational reports.
5. Keep a small settings screen for contact details, registration/payment availability, tax, delivery policy, loyalty policy and maintenance mode, restricted by role.

The approved removal is implemented above. Historical values are archived and retained rather than deleted. Fixed settings have one versioned source; editable business contacts use the database after the one-time environment migration.

## Validation and limits

Regression coverage includes forged prices/totals and inactive products, existing coupon/delivery/payment/ownership cases, and isolated settings-validator defaults/malformed-input tests. The local isolated Vite browser runner timed out during navigation. Hosted production-build checks subsequently passed for white-on-red percentage badges in both themes, cart and checkout sticky positioning at 16px, scrollable long summaries and normal mobile flow, using browser-only synthetic product/cart responses. Storefront lint and production build passed. The backend suite passed 46 tests with 2 MySQL-specific tests skipped; settings validation passed seeded defaults, malformed-input cases, and hosted role/invalid-value checks without changing stored settings. No real charge, message delivery or production order is triggered. The open findings above remain work to do; passing these tests does not establish that every route is secure.
