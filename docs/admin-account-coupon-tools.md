# Customer, staff access and coupon tools

This phase replaces the customer directory, staff account controls and coupon editor with the shared admin workspace. Customer details include real contact data, recent order history and access changes; the invented map coordinates and nonfunctional profile editor are removed. Paid order value includes processing, shipped and delivered orders and is explicitly shown before refunds.

## Account authority

The customer API and private batch resource allow super administrators, store managers and accountants. The default directory contains customers only. Staff account scope requires super access. Chat staff listings contain display identity rather than private contact data.

Managers can moderate customers only. Only super administrators can assign the fixed supported roles. Self access changes and reopening purged/deleted accounts are blocked. Access changes require the target email, a reason and the current row version. All access writes lock super rows in stable order before the target, check the actor again, and preserve at least one active super administrator. The mutation, refresh-session revocation and mandatory access audit commit together. No runtime DDL or best-effort audit occurs in that transaction. Current access-token requests still resolve role/status from the database.

Account erasure is removed from the ordinary admin action API. It needs a separate privacy workflow; changing only the users row did not erase personal data from existing order records.

## Coupon authority

The backend validates supported discount types, amount precision, percentages up to 100, whole redemption limits, strict UTC expiry, active state and actual product/category targets. Targeting uses product OR category matching. The editor retains existing targeting, requires explicit broad/all-product scope, and starts new coupons disabled. A reviewed reason is recorded with before/after snapshots. An edit checks the current version under a row lock and preserves current redemption usage. Redeemed codes cannot be renamed, and limits cannot drop below recorded usage. Hard deletion is replaced by disabling.

The public coupon quote rejects inactive products and uses server prices. The save error state keeps the draft. On an uncertain save outcome staff should refresh before retrying; a duplicate create is rejected by the unique coupon code, and a repeated old edit conflicts rather than applying again.

The public CMS summary now ignores the unauthenticated all flag; draft metadata remains restricted to authorized editors.

## Provision and verify

Before switching to the new app image, run these additive, repeatable CLIs in that image:

    php tools/migrate_account_access.php --apply
    php tools/migrate_coupon_controls.php --apply

They add row versions and dedicated audit tables. They do not rewrite account access, coupon rules or historical orders.

Validation:

    python tests/regression.py --php PATH/TO/php.exe
    npm --prefix admin-panel run lint
    npm --prefix admin-panel run build
    node tests/admin_accounts.mjs
    node tests/admin_coupons.mjs

95 backend checks: 93 passed, two native MySQL checks skipped locally. Browser checks use synthetic APIs to test conflict retention, reviewed writes, read-only accountants, existing target retention, disabling, new disabled drafts, dark mode and mobile widths. Hosted verification reads customer/staff/coupon APIs and opens screens without account, coupon or broadcast mutations. Native MySQL locking concurrency remains outside the local SQLite fixture's coverage.

Remaining work includes broadcast preview/queue workflows, delivery reporting, CMS editing and system operations. The marketing workspace shell is updated; its remaining tabs are not claimed as rebuilt here.
