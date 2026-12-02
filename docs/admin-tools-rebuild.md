# Admin tools rebuild: catalog and fulfilment

This phase replaces the product catalog, product editor, CSV importer, category manager, bulk shelving tool, and order workspace. Inventory and sales navigation share the revised admin design.

## Behaviour and server rules

- The catalog uses an authenticated endpoint that includes hidden and archived products. Physical, reserved, and available stock are separate values.
- Product updates compare the editor's version and physical-stock snapshot under a product row lock. Reductions below active reservations fail. Existing variant IDs survive edits, and foreign or duplicated IDs are rejected.
- Marketing staff can edit content and promotions. Inventory stock, shelving, variant creation/removal, and archiving require a manager. The API enforces these restrictions independently of controls in the browser.
- Bulk changes lock every selected product, compare all versions, and commit together. Archiving retains stock, media, and order history. A product can be restored through its editor.
- CSV files show a preview before any request changes data. ProductCode matches existing products. Invalid or conflicting rows show individual failures; successful rows are not silently retried.
- Category writes require staff authentication. Renames update assigned product category names in the same transaction. Reordering is committed as one list; in-use categories cannot be deleted. Hidden categories are omitted from public navigation APIs.
- Fulfilment requires a paid processing order and the sequence received, picked, dispatched. Repeating the current step is idempotent. Missing-item reports must reference ordered products and cannot exceed the remaining reported quantity. Open reports block dispatch.
- Only unpaid orders can be cancelled through the order tool. Paid cancellations use the returns/refund tool. Customer-code verification requires a dispatched order, compares the code on the server, and records completion atomically. Verification attempts use the existing rate limiter.
- Accountants have read-only order access; pickers have fulfilment access without receipt sending or handover verification. Marketing cannot read the order endpoint.
- Invoice downloads authenticate with a request header. The downloaded printable HTML contains no session token in its URL.

## Deployment

Run `php tools/migrate_admin_tools.php --apply` with the new application image before switching the app container. It adds `orders.delivered_at` only if absent. No records are deleted. Re-running it is safe.

## Verification

`python tests/regression.py --php PATH/TO/php.exe`: 62 tests, 60 passed and two native MySQL tests skipped in the local SQLite harness. The new contracts run against real PHP endpoints with disposable data. SQLite does not verify MySQL row-lock behaviour.

`npm --prefix admin-panel run lint`: zero errors, 26 existing warnings elsewhere in the admin.

`npm --prefix admin-panel run build`, then `node tests/admin_tools.mjs`: production browser checks with synthetic API responses. Includes edit conflicts, physical-stock payloads, CSV preview/apply, category ordering, fulfilment steps, missing reports, handover, responsive dialogs, and role navigation. No real orders, messages, refunds, or catalog updates are produced by browser tests.

## Remaining rebuild phases

Returns/refunds, missing-item resolution, and POS/shifts are covered by the subsequent financial-tools rebuild (see admin-financial-tools-rebuild.md). Abandoned carts, customer management, coupons, broadcasts/content, pickup locations, and staff/system tools retain their existing workflows. Their shared shell is redesigned, but they still need individual functional rebuilds and contract reviews. Variant selection/pricing/stock through checkout also needs a separate end-to-end review; preserving admin variant IDs does not complete that integration.
