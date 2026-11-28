# Architecture Notes

Deeper explanations of a few structural decisions - the "why", not just the "what". For environment
variables see `ENVIRONMENT.md`; for the deploy procedure and pre-flight checks see `DEPLOYMENT.md`.

## The `api/` / `app/` split

Originally everything - endpoints and library files alike - lived in one `api/` folder, protected
(in theory) by an `.htaccess` deny-list on the sensitive files. A security review found two problems
with that:

1. The app's own front-controller (`index.php`) resolves `/api/*` requests by taking the URL and
   building a filesystem path directly (`__DIR__ . '/api' . substr($uri, 4)`), then requiring that
   file - with no `.htaccess` awareness at all. Whether `.htaccess` was ever actually being consulted
   for these requests, on this specific stack, was genuinely unclear.
2. Even setting that aside, `.htaccess` enforcement depends on the underlying web server being Apache
   with `AllowOverride` enabled - not something to assume holds on every possible host, especially
   given the project isn't tied to one hosting provider going forward.

The fix was structural rather than another access-control rule: `db.php`, `security.php`,
`config.php`, `cors_middleware.php`, and every other file that's a library rather than an endpoint
moved into a new sibling folder, `app/`, along with `vendor/`. Nothing in `app/` is ever requested by
URL by any code path - it's not that a rule blocks it, it's that the router only ever looks inside
`api/`. This holds regardless of server software or configuration.

The router (`index.php`) also gained a path-traversal guard as part of the same change: it now
resolves the real, canonical path of any `/api/*` request and verifies it's still actually inside
`api/` before requiring it, closing a separate issue where a URL containing `..` could previously
have resolved outside `api/` entirely.

`api/data/` (JSON cache/settings files, not PHP) deliberately stayed put rather than moving with the
rest - it's not executable code, so the risk profile is different, and moving it would have touched
many more files for comparatively little benefit.

## The self-healing schema pattern (and its real limits)

Many endpoint files check whether a column or table exists and add it if not, rather than assuming
migrations have already been run. This is deliberate and mostly works well - but it has two sharp
edges worth understanding:

**It's gated behind `DB_AUTO_REPAIR`, which defaults to off.** See `ENVIRONMENT.md`. If that flag
isn't set, none of this runs.

**A specific implementation detail bit us once already, and is worth knowing about if you're adding
your own self-healing check:** running `CREATE TABLE`/`ALTER TABLE` unconditionally, on every single
request, is more than just wasteful - in MySQL/InnoDB, any DDL statement implicitly commits whatever
transaction is currently open, even when the statement is a complete no-op because the table already
exists. Two places in this codebase used to do exactly that (`logger()`'s own `system_logs`
self-heal, and `brand_settings.php`'s `site_settings` self-heal) - since `logger()` in particular is
called from dozens of places throughout the app, including from inside other functions' own
`beginTransaction()`/`commit()` blocks, this was silently committing those transactions early. The
actual writes still landed correctly; the *caller's own* subsequent `commit()` then failed with "There
is no active transaction", making an operation report failure even though it had already succeeded.
This was found via live end-to-end testing, not code review - it doesn't show up unless you actually
run a real transaction through it. Both spots now check via `information_schema` (a plain `SELECT`,
which does not trigger MySQL's implicit-commit behavior) before ever running the DDL. If you add a
new self-healing check anywhere, follow the same pattern rather than an unconditional `CREATE TABLE`/
`ALTER TABLE`.

Fresh installations use the consolidated `api/schema.sql` baseline through
`tools/install_database.php`. It includes fields such as `products.status` that
were missing from the historical SQL. The installer refuses existing databases
and records historical migrations as represented; keep `DB_AUTO_REPAIR=false`
and add future changes as new migrations. Existing installations require a
reviewed upgrade plan. See `DEPLOYMENT.md`.

## Order fulfillment: the picker workflow

Orders move through picker stages (`Received → Picked → Ready for Pickup`/`Dispatched`), tracked as a
derived value (the latest matching entry in `order_status_logs`, not a literal column on `orders`) and
surfaced to the admin panel as `picker_stage`. The final "customer actually got it" step uses a shared
delivery-code mechanism (`delivery_otp` + the `verify_delivery` action) for **both** pickup and
door-to-door orders - the wording shown to staff and customers differs based on `delivery_method`
(e.g. "ready for pickup" vs. "dispatched and on the way"), but it's one underlying mechanism, not two.

This wasn't always the case. An earlier, separate QR-code-based verification system
(`pickup_qr.php`/`pickup_verify.php`, plus `pickup_qr_code`/`pickup_verified_at`/`pickup_verified_by`
columns) was built specifically for pickup orders, reasonably well-secured on its own terms - but it
turned out to have no UI wiring on either the customer or staff side; nothing in either frontend ever
called it. It was retired in favor of extending the one mechanism that was actually in daily use,
rather than finishing the build-out of a second, parallel one. If you ever see references to pickup
QR codes in old notes or the development log, this is why they no longer exist in the codebase.

## Uploaded file storage

Upload endpoints (`upload_image.php`, `admin_slider.php`, `admin_partners.php`, `upload_branding.php`)
go through a small abstraction (`app/storage.php` + `app/storage/`) rather than calling
`move_uploaded_file()`/building filesystem paths directly. Two drivers exist behind one interface:

- `LocalDiskStorage` - the default, writes to `api/uploads/` exactly as before this abstraction
  existed.
- `S3CompatibleStorage` - works against any S3-compatible object storage (Backblaze B2, real AWS S3,
  Cloudflare R2, DigitalOcean Spaces) via raw cURL and AWS Signature V4 request signing - no
  Composer/AWS-SDK dependency. The signing logic is verified against official AWS-published worked
  examples in `app/storage/test_sigv4.php`; re-run it (`php app/storage/test_sigv4.php`) if that file
  is ever touched.

Which driver is active is controlled entirely by `STORAGE_DRIVER` (see `ENVIRONMENT.md`) - switching
later is a configuration change, not a code change to any endpoint. Nothing about local uploads
already on disk migrates automatically when the driver changes.


## Audit repair boundaries (28 November 2026)

The code has reusable utilities, but endpoints still combine HTTP handling,
validation, SQL, pricing and side effects. Large files are a symptom: staff
product management exceeds 1,500 lines, checkout exceeds 900, and security.php
contains several unrelated services. New features should extend shared rules
rather than copy a handler and change its permission or pricing logic.

The repair pass introduced these boundaries:

| Module | Responsibility |
| --- | --- |
| `app/http.php` | Canonical file containment, static MIME allowlist, CLI-only guard |
| `app/batch_access.php` | Role policy for private batch resources |
| `app/checkout.php` | Positive integer line validation, duplicate-line merging, totals, cancellation stock restoration |
| `app/shipping.php` | One regional shipping quote for estimates and checkout, accepting region codes and names |
| `app/payments.php` | Successful GHS transaction verification with bounded gateway timeouts |
| `app/order_utils.php` | Pending-to-processing transition and one-time stock consumption |

Order creation, stock changes, and idempotency completion commit together.
Only pending orders can enter payment completion. Pending cancellations release
reservations without adding physical stock. A paid cancellation restores stock
once; the existing refund flow still requires staff handling. Notification queue
setup and logging must not issue DDL inside another operation's transaction.

Tests run with `python tests/regression.py --php /path/to/php`. They copy actual
endpoints into a temporary app, seed synthetic SQLite data, and stub gateway
responses. Production configuration and credentials are never loaded. PHP needs
PDO SQLite and mbstring extensions. No pip dependencies are needed.

These tests cover HTTP authorization, traversal, logout, fees, quantities,
reservation/cancellation stock, repeated payment verification, rollback and
checkout retries. SQLite strips `FOR UPDATE` and translates MySQL date syntax;
it does not validate MySQL row locks, DDL, production migrations, or concurrency.
A separate MySQL staging run remains necessary before release.

The next structural work should split product management into validation,
repository queries and mutations, and split checkout UI into address, payment
and review components. Replace request-time schema repair with explicit reviewed
migrations. Move one behavior at a time and keep the regression suite green.


## Second audit pass: reusable frontend and native MySQL checks

Storefront context hooks now live in `storefront/src/hooks/use*.js`, while their
provider components retain their existing files in `context/`. Shared pagination
in `useResettablePagination` resets correctly when search/filters change and then
change back. `browserStorage.js` centralizes safe optional JSON preference reads.
Profile drafts are isolated per account and no longer overwritten by background
profile refreshes. Notification lists are also tagged to their owning account.

`app/config.php` reads settings through `eh_env_value`, so deployment variables
remain available when PHP's `variables_order` excludes `E`. Composer dependencies
now have one root manifest/lockfile; the obsolete copies under `api/` were removed.
The root install still writes `app/vendor/`.

The regression runner now supports an isolated native MySQL server, including
prepared statements, concurrent completion of one order from two PHP processes,
and the actual database bootstrap's traffic/restriction middleware. Traffic
monitoring has one caller in `db.php`; including the module no longer logs twice.
See `tests/README.md` for repeatable PHP, MySQL and browser commands and limits.

The admin CMS uses a reusable `RichTextEditor` and `sanitizeEditorHtml` boundary
for stored/input/exported HTML. This replaces the older Quill 1 adapter. The new
Quill 2 dependency still has an unpatched upstream HTML-export advisory; the
advisory remains visible in npm audit rather than being hidden or forced away
through a dependency downgrade. The shared sanitizer removes executable markup
and restricts iframe embeds to trusted video hosts.
