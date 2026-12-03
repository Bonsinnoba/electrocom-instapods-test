# Local regression checks

The tests use synthetic accounts/products and intercept payment, messaging and
browser API calls. They never load the application environment or production
database credentials. Run commands from the repository root.

## PHP endpoints

Run `composer install` from the repository root first. PHP needs PDO SQLite,
PDO MySQL and mbstring extensions. No Python packages are required.

```powershell
python tests/regression.py --php C:/path/to/php.exe
```

For real InnoDB locks and the production database bootstrap, start a disposable
MySQL server bound to `127.0.0.1:33317`, with an empty root password and a separate
scratch data directory. Do not use an existing application server. The runner
creates and deletes its own randomly named `electrocom_audit_*` database:

```powershell
python tests/regression.py --php C:/path/to/php.exe --mysql-client C:/path/to/mysql.exe --mysql-port 33317
```

MySQL mode executes native SQL with real prepared statements and `FOR UPDATE`.
It also races two independent PHP processes completing the same payment, and
checks the actual database bootstrap logs once and enforces access restrictions.
SQLite mode skips those two MySQL-specific cases. Neither mode establishes that
historical production migrations apply to a live database without conflicts.

## Actual fresh-database baseline

```powershell
python tests/fresh_database.py --php C:/path/to/php.exe --mysql-client C:/path/to/mysql.exe --mysql-port 33317
```

Uses the same isolated loopback server and temporary API harness, but installs the
actual `api/schema.sql` through the CLI installer instead of the simplified test
schema. Creates only randomly named `electrocom_audit_*` databases, then removes
them. Nine checks cover baseline/migration records, refusal to reinstall or use
missing/mismatched configuration, catalog queries, checkout, cancellation,
idempotency, picker/pickup handoff and the real database bootstrap. Provider calls
remain synthetic. It does not validate upgrades of existing databases.

## Browser checks

```powershell
npm --prefix tests ci
npm --prefix tests run test:browser
```

The Windows default is the installed Chrome executable. Set `CHROME_PATH` for
another executable. The runner starts temporary Vite servers, tests actual
checkout/catalog/profile/CMS components, intercepts all API calls, blocks external
resources, and removes its temporary harness files afterwards. Backend payment
processing is covered by the PHP tests rather than a live gateway.

## Current remaining review

The admin linter exposes existing unused code and hook-dependency warnings. They
remain visible instead of being globally suppressed. Quill 2.0.3 has an upstream
HTML export advisory with no published patch; CMS input and exported HTML now
pass through a shared DOMPurify boundary, including a restricted video-host
allowlist. The npm advisory remains visible for tracking and further review.


## Verified on 28 November 2026

- Native MySQL 8.4.13.1: 36 tests passed, including two-process payment completion
  and the real database bootstrap. SQLite: 34 passed, 2 MySQL-only cases skipped.
- Fresh-database baseline: 9 checks passed on native MySQL with repair disabled.
- Browser: 7 checks passed for coupon rendering, router navigation, filter/pagination
  reset, profile account isolation, stored JSON fallback, CMS editing/saving and
  unsafe HTML removal. External resource failures in the test log are intentional
  network blocks; application APIs are intercepted with synthetic responses.
- Both frontend production builds passed. Storefront lint has no errors/warnings;
  restored admin lint has no errors and 42 visible cleanup warnings.
- Root Composer and storefront npm audits: no findings. Admin npm audit: two
  low-severity package findings from one unpatched Quill HTML-export advisory
  (https://github.com/advisories/GHSA-v3m3-f69x-jf25). Sanitization is an application
  boundary improvement, not an upstream package patch.

Reviewed moderation/pickup checks: build the admin bundle and run `node tests/admin_review_pickup.mjs`; build the storefront bundle and run `node tests/storefront_inbox_settings.mjs`. These use synthetic API responses. `php tests/public_business_settings.php` checks public business-hour/address policy. The endpoint regression suite includes backend moderation, pickup and immediate in-app availability checks.

Homepage media: after building the corresponding bundles, run `node tests/admin_homepage_media.mjs` and `node tests/storefront_homepage_media.mjs`. Writes are intercepted with synthetic data. The endpoint regression suite additionally checks media permissions, upload bytes, failed-save cleanup, retained replacements, draft publication, revision conflicts, operation replay, complete ordering and legacy entity/link safety.
