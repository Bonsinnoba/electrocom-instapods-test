# Admin financial tools rebuild

This phase replaces Returns & Refunds, Missing-item Resolution, and Point of Sale / cash shifts. These tools use the same responsive light/dark workspace as the catalog.

## Fixed operating rules

- A physical return requires a delivered order, a returnable purchased quantity, a reason, and confirmation that the goods were received. The existing windows are 48 hours for counter purchases and seven days from delivery for online purchases.
- Inspection and restocking are separate choices. Damaged/quarantined goods create a confirmed return without increasing sellable stock. Approval and direct returns share quantity limits, order locks, and operation replay protection. Customer requests reserve returnable quantity but never add stock.
- Refund entitlement allocates the original paid total across original purchased quantities. It includes order-level discounts and charges proportionally, caps the result at the original paid total, and subtracts every processed or pending payout. Browser prices and amounts cannot increase the entitlement.
- Cash payouts require the acting staff member's open shift and sufficient recorded drawer funds. The refund and its ledger entry commit together.
- Self-service cancellation applies only to unpaid pending orders. Paid customers are directed to support for the recorded staff cancellation/refund workflow.
- New loyalty-point refunds and direct voids of completed POS sales are removed. Loyalty points are not a cash wallet. Existing records remain intact. Completed sales use the return/refund workflow.
- Gateway refunds are saved as pending before the external call, with a unique gateway reference. A lost response cannot trigger an automatic resend. Only one pending refund per order is allowed. A known gateway refund can be checked through the read-only Paystack status API; a request with no confirmed gateway ID stays reserved and needs reconciliation in Paystack using the displayed request reference. The tool never guesses that an uncertain payout failed.
- Refund webhooks match an exact gateway ID or refund request reference, validate amount/currency, serialize status changes under the order lock, and do not automatically reverse a final state. Ambiguous or conflicting events remain in the webhook failure queue for review.
- Paystack signatures use HMAC SHA-512. The legacy API-secret header remains supported. Deployments using the newer timestamped header can set PAYSTACK_WEBHOOK_SECRET; its timestamp tolerance is 300 seconds. No signing secret is exposed in the admin.

## Missing items

A customer's app choice records consent and leaves dispatch blocked. Staff then record one of these outcomes:

- Original goods found and picked: close the report without changing stock.
- Send available goods / refund missing quantity: preserve the paid order, create a refund entitlement for the missing quantity, and exclude it from the picking quantity. Missing goods are never restocked.
- Cancel the remaining order: create the remaining refund entitlement and restore only goods that were actually available. Refund payment is issued separately.

A replacement with a different SKU is not represented as a completed exchange. Staff must arrange an agreed supported resolution; the tool does not silently substitute or reprice paid items. Old replacement choices remain visible for follow-up. Historical resolutions are retained rather than rewritten.

## Point of sale and shifts

POS starts with a draft. A server quote includes current active products, available stock, sale discounts, manual discount reason, and configured tax. Checkout rechecks the quote and validates counted cash or an explicitly confirmed external-terminal reference. It requires an open shift and commits order, stock, loyalty earning, and financial ledger together.

External terminal transaction references cannot be recorded as two sales. Sales and cash movements have stable operation keys. Unconfirmed sale reviews survive reload in browser storage. Staff can retry the same sale, or check its outcome; cancelling an unrecorded attempt leaves a server tombstone so a delayed original request cannot record a second sale. Collected cash or terminal payments must still be reconciled when abandoning an unrecorded attempt.

Held drafts are scoped to the staff account. Older offline queue entries are preserved with an advisory and are never replayed automatically. External terminal payments are staff-confirmed counter transactions; this does not claim to verify an external terminal electronically.

Closing a shift locks it while deriving the expected cash from the ledger and records counted cash and variance. Negative or malformed amounts are rejected. Closed shifts cannot accept new movements or sales. Historical ledger records are retained; this migration does not retroactively reconcile earlier voids or financial discrepancies.

## Deployment and validation

Before switching the app container, run the new image with:

    php tools/migrate_admin_finance_tools.php --apply

This additive, repeatable CLI provisions operation replay records, refund references, return inspection/source fields, POS channel metadata, and the existing cash tables. It does not delete or rewrite historical financial records.

Local verification uses real PHP endpoints with disposable SQLite fixtures and simulated gateway replies. The harness cannot contact Paystack. Native MySQL lock checks remain separate. Production browser checks use synthetic APIs for mutations; hosted QA reads the live tools without recording sales, payouts, cash movements, or receipt messages.

Run:

    python tests/regression.py --php PATH/TO/php.exe
    npm --prefix admin-panel run lint
    npm --prefix admin-panel run build
    node tests/admin_finance_tools.mjs
    node tests/admin_tools.mjs

Provider contracts checked against [Paystack refunds](https://paystack.com/docs/api/refund/) and [webhook verification](https://paystack.com/docs/payments/webhooks/).

Verified in this phase: 81 PHP endpoint checks, 79 passed and two native MySQL checks skipped; both admin browser suites passed. Admin lint has no errors (16 existing warnings). Storefront and admin production builds passed. Hosted verification is read-only.
