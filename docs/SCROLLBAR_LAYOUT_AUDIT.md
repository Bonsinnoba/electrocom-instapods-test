# Scrollbar and missed-page layout audit

The storefront now applies native light/dark color schemes and thin themed scrollbars to the viewport and nested scrolling areas. Intentional horizontal navigation scrollers remain available. The admin already uses the same native scrollbar scheme.

The shop filter and sort controls share a 40px height. Cookie Policy, Privacy Policy, Terms of Service and published custom CMS pages use the shared information-page layout. Policy content is preserved. Reset-password and order-success screens use compact storefront spacing. The admin Help Center uses the rebuilt tools styling.

## Route coverage

`node tests/site_layout_audit.mjs` serves production builds and intercepts APIs with synthetic fixtures. It checks all 24 storefront route cases and 21 admin routes at 390, 768 and 1440 pixels in light/dark themes. Published and unpublished CMS content are covered, including a wide table. Checks include viewport overflow, native color scheme and scrollbar width, nested scroller schemes, JavaScript errors, and mobile sort/filter alignment. `AUDIT_AREA=store|admin` selects a single area. Reports and screenshots are written outside the repository under `.audit-runtime/site-layout`.

## Additional checks

`node tests/product_modal_panel.mjs` checks independent product-panel scrolling and reachable purchase controls in short windows and on phones.

`node tests/admin_review_pickup.mjs` checks pickup/review dialogs, sidebar/table/viewport scrollbars and both themes.

`node tests/shopping_visuals.mjs` checks populated cart/checkout sticky summaries, tall-summary scrolling, mobile flow and discount badges.

These are browser/layout checks with mocked business APIs. They do not perform live purchases, send messages, or verify external email/SMS/payment delivery.

## Verified result — 3 December 2026

All 270 route/theme/width combinations passed (144 storefront, 126 admin). The system overview fixture initially lacked its runtime snapshot; its six combinations passed after correcting the synthetic reply. Product modal, admin pickup/review scrollbar checks, and populated shopping-panel checks also passed. Both production builds and targeted lint checks passed. External-provider tests remain deferred.
