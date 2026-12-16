# Catalog item shipping

In **Catalog → edit product → Details**, set **Item shipping fee per unit (GHS)**. Zero means no item shipping fee. One product fee applies to all its variants. Product cards and product details show either the per-unit charge or **Free item shipping**; this does not waive the base location fee.

For both delivery and pickup:

`Total shipping = base zone/location fee + sum(item fee × quantity)`

Door delivery keeps the current regional base rates and the existing high-subtotal promotion on the base fee only. Pickup uses the selected active pickup location's fee. Item charges are not discounted by that regional promotion. Checkout requests the item charges from the server, displays base and item components, and blocks payment while the shipping quote is pending or failed. Quantities and item IDs are accepted; submitted shipping prices are ignored. Order creation recalculates shipping and checks catalog fees under the product locks.

New orders save both shipping components for their invoices. Changing a product fee does not reprice existing orders. Old invoices continue to show their original recorded delivery or pickup charge. Procurement quotes/invoices retain their separately negotiated delivery/collection field.

## Migration

Take and verify a database backup, then run `php tools/migrate_item_shipping.php --apply` before activating the new application image. Run this after the baseline schema for fresh installations too. It is safe to repeat. Existing product fees start at zero; historical shipping breakdowns remain null and their recorded totals are preserved. No arbitrary charges are assigned to existing products.

## Verification

The shipping/catalog/checkout cases in `tests/regression.py` verify multiplication, pickup and delivery, fake submitted fees, base-only promotions, invalid inputs and preserved order charges. `tests/item_shipping.mjs` uses production bundles with synthetic APIs for the storefront badge, breakdown, responsive layout and failed-quote payment guard. `tests/item_shipping_mysql.php` requires an explicitly named disposable QA database for native migration checks.
