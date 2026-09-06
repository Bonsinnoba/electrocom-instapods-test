# Deployment

## The actual procedure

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

**`DB_AUTO_REPAIR`.** Confirm this is actually set (see `ENVIRONMENT.md`) - if it's silently unset on a
given environment, the schema self-healing that a lot of endpoints rely on simply doesn't run, and
the only thing keeping the app working is whatever schema state already happens to exist.

**Rotate credentials if this is a fresh setup coming from an earlier compromised state.** A prior
security review found the database password had been committed to git history early in this project,
and separately found an unauthenticated debug endpoint that had been echoing it in plaintext. If
you're setting up a new environment using an old `.env` or an old database dump, rotate the DB
password rather than carrying it forward.

**`VITE_PAYSTACK_PUBLIC_KEY`** in `storefront/.env.production` - if this is still the placeholder
value, checkout/payment will fail. Needs a real key, then a storefront rebuild.

## Setting up a fresh database

`api/schema.sql` is an old baseline, not a clean pre-migrations snapshot - importing it and then every
file in `api/migrations/` in order will hit a few real conflicts:

- A handful of migrations try to (re-)add columns `schema.sql` already has (`delivery_method`,
  `version`, and similar) - these fail with a duplicate-column error and can be skipped safely.
- `0010_create_refunds_table.sql` has a malformed foreign key and fails outright on import.
- `008_order_tracking_timeline.sql` references a `picking_tasks` table that doesn't exist yet at that
  point in the migration sequence.

None of this matters much on an environment whose database has been running continuously since
early in the project - the real schema state was built up incrementally over time and none of these
gaps apply to it. It matters a great deal if you're ever bootstrapping a **genuinely fresh** database
from the files in this repo alone (a new environment, a disaster-recovery restore, a new host).

**The one gap `DB_AUTO_REPAIR` does not cover:** `products.status` is required by both the core
product-listing query (`get_products.php`) and product management (`admin_products.php`), but is
created by nothing in this repo - not `schema.sql`, not any migration, not any self-healing check,
even with `DB_AUTO_REPAIR` turned on. An existing production database almost certainly already has
this column from an undocumented manual fix at some point. A genuinely fresh database will not, and
the storefront's product listing will fail immediately (`500`, "Unknown column 'p.status'") until
it's added by hand:
```sql
ALTER TABLE products ADD COLUMN status VARCHAR(20) DEFAULT 'active';
```

A few other columns only self-heal via a *specific* file having been loaded at least once (not
gated by `DB_AUTO_REPAIR` alone, but by which endpoint happens to run first) - `discount_percent`
and `sale_ends_at` on `products` only get added once `admin_products.php` has been hit; `delivery_otp`
on `orders` only gets added once `orders.php` has. On a live server this resolves itself the first
time anyone uses the admin panel or places an order; on a scripted fresh setup, hit those endpoints
once (even a request that 401s is enough - the self-heal runs before the auth check in most of these
files) before expecting checkout to work end to end.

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
