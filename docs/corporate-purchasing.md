# Corporate quotes and invoices

Customers can open **Corporate quotes** from the storefront menu, footer or Orders page (`/corporate`). Sign in, enter the institution and purchasing contact, and describe the required items. The form can copy items from the current cart. Customers see their own requests and issued documents here, review the items and terms, download a printable copy, and accept or decline an unexpired quotation.

Managers use **Orders & sales → Quotes & invoices** (`/sales?tool=corporate`). Open a request and prepare a quote, or create a standalone quote/invoice for an offline institution. Link an existing customer account ID to make issued documents available in that customer's account; an offline document can instead be downloaded and shared manually. Accountants can review and download, while super administrators and store managers can prepare and issue documents.

Add catalog variants or custom descriptions, quantities and prices, discount, delivery fee, deadline and terms. Save the draft, review the server-calculated totals and recipient, then explicitly issue it. Issued prices and issuer details are frozen. Create an invoice draft from a current issued or accepted quote, review it, then issue it separately. A quote can have only one invoice. Voiding requires a recorded reason; accepted or invoiced quotes cannot be voided through this tool.

These are procurement documents. Issuing an invoice or accepting a quote does not record payment, reserve stock or create a fulfilment order. Staff must verify payment and arrange the order through the existing sales process. Issued documents generate account notifications; this feature does not send SMS or email attachments. Downloads use the signed-in session and contain no authentication token in the URL.

Customer access is scoped to the shopping session, including staff members shopping personally. Staff accounts with orders appear in the customer directory, but their access controls and private staff audit history remain under Staff & access. Simulated orders do not contribute to paid customer value.

## Installation

Run the additive migration for both existing databases and fresh installs after the baseline schema:

```sh
php tools/migrate_corporate_documents.php --apply
```

Take and verify a database backup first. The migration is safe to repeat and creates four tables without issuing documents or notifications. The baseline `api/schema.sql` remains unchanged. Documents use integer pesewas, immutable operation keys for retries, version checks for concurrent edits, and transactional audit records.

## Verification

`tests/regression.py` covers ownership, staff shopping scope, draft privacy, issued document immutability, totals, retries, and unchanged stock/payment state. `node tests/corporate_orders.mjs` exercises production frontend bundles with synthetic APIs, request-to-invoice review, Orders filters, mobile layouts and the shared print renderer. No real customer messages or payments are used in these checks.
