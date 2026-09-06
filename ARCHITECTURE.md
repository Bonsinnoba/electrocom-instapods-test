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

**Not everything self-heals via this flag at all.** `products.status` is required by core code but
created nowhere - not by a migration, not by any self-heal check, `DB_AUTO_REPAIR` or not. See
`DEPLOYMENT.md`'s "Setting up a fresh database" section.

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
