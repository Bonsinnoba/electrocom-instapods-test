# Deployment

For the new Oracle staging containers, see [deploy/staging/README.md](deploy/staging/README.md).
The procedure below describes the previous InstaPods host.

## Previous InstaPods procedure

This app is deployed as: PHP backend + pre-built frontend static files, all in one repo, one deploy.
**The frontends are never built on the server** - InstaPods' build step only runs `composer install`
for the PHP backend; it does not run `npm install`/`npm run build` for either React app. If you skip
the local build step below, the server will happily deploy stale (or missing) frontend files.

1. **Build the frontends locally**, not on the server.
   ```bash
   cd storefront && npm install && npm run build      # output: storefront/dist/
   cd admin-panel && npm install && npm run build      # output: admin-panel/dist/
   ```
   Do this on a real local machine, not over the deploy host's own shell - a past attempt to build
   `admin-panel` directly over InstaPods' SSH shell ran out of memory (it has roughly 488Mi RAM
   available, not enough for that build).

2. **Copy the build output into `public/`:**
   - `storefront/dist/*` → `public/`
   - `admin-panel/dist/*` → `public/admin/`

3. **Commit and push.** Before pushing, sanity-check `git status` for anything unexpected -
   whole-folder replace workflows (deleting `admin-panel/src` and re-extracting a fresh build, for
   instance) can silently lose untracked/gitignored files that a zip built from a clean clone
   wouldn't have contained.

4. **Deploy** (Deploy Now / auto-deploy). This runs `composer install` on the server - see below for
   why `composer.json`'s `vendor-dir` setting matters here specifically.

## Things to check after every deploy, not just the first one

**Composer's vendor directory.** `composer.json` sets `"vendor-dir": "app/vendor"` - if this setting
is ever missing (e.g. from a stale `composer.json` on a different branch, or a manual edit), a fresh
`composer install` recreates `vendor/` at the repo root instead, which is exactly the pre-restructuring
location. Every file that expects `app/vendor/autoload.php` (`app/config.php`, `app/notifications.php`,
`api/social_auth.php`, `api/email/EmailEngine.php`) would break at once. Check the deploy's build log
for where `vendor/` actually landed if anything email/OAuth-related stops working after a deploy.

**`DB_AUTO_REPAIR`.** Keep this false for deployment. Apply and verify reviewed schema changes
explicitly; endpoint-driven schema changes can cause implicit commits and depend on request order.

**Rotate credentials if this is a fresh setup coming from an earlier compromised state.** A prior
security review found the database password had been committed to git history early in this project,
and separately found an unauthenticated debug endpoint that had been echoing it in plaintext. If
you're setting up a new environment using an old `.env` or an old database dump, rotate the DB
password rather than carrying it forward.

**`VITE_PAYSTACK_PUBLIC_KEY`** in `storefront/.env.production` - if this is still the placeholder
value, checkout/payment will fail. Needs a real key, then a storefront rebuild.

## Setting up a fresh database

`api/schema.sql` is now a consolidated MySQL 8.4 baseline with 57 current tables.
It includes the product status/discount fields, order delivery/receipt fields,
returns/refunds, authentication, queues, settings, POS and runtime logging tables.
Historical migrations through 040 are recorded as represented by the baseline;
removed branch and knowledge-base tables are omitted from the resulting schema.
**Do not import the baseline and then replay the historical migration directory.**

Create an empty database with `utf8mb4` / `utf8mb4_unicode_ci`, then run:

```sh
php tools/install_database.php --database=electrocom_staging
```

The installer reads **only process environment variables**: `DB_HOST`, `DB_PORT`,
`DB_NAME`, `DB_USER`, `DB_PASS` and `DB_SSL`. It deliberately ignores `.env` files
and application defaults. The `--database` argument must equal `DB_NAME`. Set
`DB_SSL=false` for the private staging Docker network; remote TLS connections
require `DB_SSL=true` plus a readable `DB_SSL_CA` certificate file.

The installer requires an existing empty database, takes an installation lock,
refuses tables/views/routines/events already present, and records the baseline
version and SHA-256 on success. It creates no accounts, sample products or secrets.
It needs permission to create tables and indexes in that database. MySQL DDL is
not transactional: if installation fails after starting DDL, inspect the partial
schema and retry in a new empty database. The installer never drops existing data.

Keep `DB_AUTO_REPAIR=false`. New schema changes belong in new versioned migrations;
the historical files remain for older installations. Existing databases need a
separately reviewed upgrade plan; neither this baseline nor its migration tracking
records should be applied to them. See `tests/README.md` for disposable MySQL tests.

## Web server configuration

**Do not rely on `.htaccess` for anything security-sensitive.** It's still present and still
reasonable to keep as defense-in-depth, but a security review found real reason to believe it isn't
actually protecting anything on this stack: the app's own router (`index.php`) resolves and requires
`/api/*` files directly by filesystem path with no awareness of `.htaccess` rules at all, and even if
the underlying web server does independently honor `.htaccess`, that depends on server-specific
settings (Apache with `AllowOverride` enabled) that may not hold on every host. The actual protection
for anything sensitive is now structural: those files live in `app/`, not `api/`, and are not present
anywhere a URL could reach regardless of server configuration. Don't add anything genuinely sensitive
back into `api/` on the assumption that `.htaccess` will cover it.

## A cheap smoke test worth running after any structural change

Register a test account, place a real order (a `payment_method` other than a card - anything that
skips Paystack verification - lets you test the full flow without a live payment gateway), and walk
it through the admin panel's picker workflow (Received → Picked → Ready for Pickup/Dispatched → the
verification-code step). This exercises the database layer, the auth layer, and the order-fulfillment
logic together, and has caught real bugs that reading the code alone did not - including a case where
every picker-workflow action was silently succeeding at the data layer while reporting failure to the
person clicking the button.


## Release gates after the November audit repairs

- Run the PHP and native MySQL regressions described in `tests/README.md`.
  Native MySQL mode now tests order/payment/cancellation behavior, real row locks,
  and the database bootstrap against synthetic data. The fresh-database suite also
  installs the actual baseline and tests the picker/handoff flow. Existing-database
  upgrades and real providers still require staging validation.
- Check the real database has the order, order-idempotency, notification-queue and
  token-revocation tables/columns required by the endpoints. New installations use
  the baseline installer above. Existing databases still require a reviewed upgrade
  plan; do not substitute automatic repair for that review.
- Reconcile historical physical inventory and paid orders. Fixing future stock
  movements cannot repair quantities already inflated by cancelled reservations or
  payments that previously skipped completion.
- Complete paid-cancellation refunds through the existing staff refund workflow.
  Customer cancellation currently records the refund need; it does not call the
  payment gateway's refund API automatically.
- Rotate deployed credentials before relaunch because the old router could disclose
  application environment files. Verify routing to source/configuration, SQL files,
  internal API libraries and maintenance/cron scripts is blocked on the actual host.
- Run both frontend lint/build commands and dependency audits. Storefront and root
  Composer vulnerabilities were cleared in the second pass. The admin linter still
  reports cleanup warnings, and its Quill 2 dependency has an unpatched low-severity
  export advisory; review the sanitizer boundary and the remaining advisory before
  release. Copy both updated frontend builds into `public/` / `public/admin/` using
  the procedure above. These repair passes do not publish build output.
