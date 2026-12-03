# Exact-variant returns and complete journey checks

Returns now reference the immutable purchased order line (`order_returns.order_item_id`). Customers select their variant from server-provided purchased lines, including SKU and remaining quantities. Staff can record multiple separately identified lines in one received-goods action, or approve each customer request after inspection. Pricing, ownership, remaining quantities, inspection and restocking remain backend enforced.

Approval cannot change a request that already identifies a different variant. Resellable goods replenish both parent stock and the selected variant, once. Damaged goods stay quarantined. If a purchased variant is missing or its SKU/attributes have changed, restocking fails and rolls the transaction back; staff can instead record quarantine without changing inventory.

Return value uses each identified line's original purchase price and the existing order discount/tax allocation. Expensive and inexpensive variants are no longer averaged. Existing unresolved product-only receipts reserve the shared product balance; until identified, historical confirmed returns are valued conservatively against the cheapest remaining purchased units. This never increases an existing refund ceiling or issues money automatically.

The additive migration retains historical records as unassigned. Inspectors identify an older pending request when one purchased line can contain its quantity. If an old request combines several variants, reject it with an explanation and record the inspected lines separately using the order lookup. This preserves the original request history and avoids guessing a variant or silently rewriting a processed receipt.

Before replacing the application container, run:

```sh
sudo docker compose -f deploy/staging/compose.yaml run -T --rm --no-deps --user www-data app php tools/migrate_return_lines.php --apply
```

Validation covers a two-variant discounted checkout, payment confirmation using an isolated gateway fixture, picker assignment and acceptance, independent inspection, packaging and dispatch gates, customer-code handover, an exact-variant customer return, quarantine and an idempotent cash refund. Separate tests cover resellable stock, mismatched/foreign lines, repeat requests, concurrent inspections, historical pending quantities and missing catalog rollback. Browser tests cover the customer selector and mandatory staff variant selection. No real customer order or provider transaction is created by these checks. Live email, SMS and payment-provider verification remains deferred by the owner.

Validation on 3 December 2026: the complete 156-test endpoint suite, production-build customer/admin browser checks, and isolated native MySQL concurrent inspections are covered. The native test verifies one resolution and one restock under concurrent inspection, exact refund value and rejected over-returns; its disposable database is removed after the run.
