# Oracle staging preparation

This is the new container deployment path. The older InstaPods procedure in
`DEPLOYMENT.md` does not apply to this build: both frontends are built inside the
image, and local `.env`, vendor, uploads and old public bundles are excluded.

**Readiness:** the consolidated fresh-database baseline and installer have passed
native MySQL integration tests, including checkout and picker/pickup handoff.
Database initialization is an explicit one-time step below. A green MySQL
container health check proves connectivity, not application schema readiness.
The full ARM64 image build and Compose deployment have now passed on Ubuntu 24.04
in Oracle London. Both frontend bundles are built from source. The fresh schema,
14 test products, uploaded images and newly passworded test accounts are installed.
Internal storefront/admin routes, product/homepage APIs, customer/super login,
and source/CLI access boundaries have passed smoke checks. Public HTTPS must also
be checked after opening Oracle ingress ports 80 and 443.

## Configuration

On the VM, install Docker Engine and the Compose plugin, then work from this
directory. Copy `.env.example` to `.env`, restrict permissions to the owner, and
fill every blank secret with a different random value. Generate each value with
`openssl rand -hex 32`. Keep the password pepper and encryption key stable after
creating users/data. Set the domain and APP_URL to the testing hostname or a domain pointing to the VM.
The first test deployment uses `electrocom.130-162-165-148.sslip.io`.
`ALLOWED_ORIGINS` is explicitly set to APP_URL for browser requests.
Use Paystack test keys. Email/SMS and social login need separate staging provider
configuration before those features can be tested. Email is disabled explicitly
in Compose; add reviewed provider variables there when enabling it. Compose passes
only declared settings into PHP, keeping the MySQL root password out of the app.

The containers keep MySQL and Apache off public host ports. Only Caddy publishes
80/443; it provides certificate management once DNS points to the VM and these
ports are reachable. See [Caddy HTTPS requirements](https://caddyserver.com/docs/quick-starts/https).
Restrict SSH to your own address in the VM firewall and Oracle ingress rules.
The search-engine header discourages indexing; it does not restrict access.

## Build and database preparation

```sh
docker compose config --quiet
docker compose build --pull app
docker compose up -d db
docker compose run --rm --no-deps --user www-data app php tools/install_database.php --database=electrocom_staging
```

Do not run `docker compose config` without `--quiet` in a shared transcript: its
expanded output contains secrets. Wait for the database to become healthy before
running the installer. It creates no accounts or catalog entries; provision staging
staff and synthetic catalog data before running `docker compose up -d`. Never import customer data or reuse
the old production credentials for staging. Changing a MySQL password in `.env`
does not update users inside an already initialized database volume.

The source router handles every HTTP request; Apache never directly serves API
files, environment files, SQL, source libraries or uploaded PHP. After starting,
verify the storefront, `/admin/`, login, uploads and checkout. Confirm source-file
requests are denied, CLI endpoints return 403, and payment tests use test mode.

## Scheduled jobs and persistence

After the schema and manual flows pass, configure host cron jobs to run CLI
commands, for example (from this directory):

```sh
docker compose exec -T --user www-data app php api/cron_process_emails.php
docker compose exec -T --user www-data app php api/cron_process_notifications.php
docker compose exec -T --user www-data app php api/cron_process_webhooks.php
docker compose exec -T --user www-data app php api/cron_reconcile_payments.php
```

Review each job's frequency and provider settings before scheduling. Use host
`flock` to prevent overlap; capture logs. No workers run automatically in this
package. Other business jobs need their own schedule review.

Database, uploads, runtime files, backups and TLS certificates use named volumes.
`docker compose down` preserves them; **`down --volumes` destroys them**. A named
volume is not a backup: export MySQL and copy uploads to storage outside the VM,
and verify restoration before relaunch. Rebuild the app when frontend keys or
URLs change; recreate containers after runtime environment changes. Record
resolved image digests after validation for repeatable releases.

## GitHub source and updating the current test server

The Oracle checkout is `/opt/electrocom` and tracks the dedicated `staging/oracle`
branch of `Bonsinnoba/electrocom-instapods-test`. The first deployment did not
change `main`. Secrets, test account credentials, database exports and media were
transferred separately over SSH and are not part of deployment commits.

To deploy a reviewed update after pushing it to that branch:

```sh
cd /opt/electrocom
git pull --ff-only
cd deploy/staging
sudo docker compose config --quiet
sudo docker compose build app
sudo docker compose up -d
sudo docker compose ps
```

Apply any new migrations explicitly before using features that depend on them.
Do not rerun the fresh-database installer or initial data import on this populated
instance. Back up the database and uploads before schema or data changes.
The commands above preserve the named database and upload volumes.

Automatic deployment through GitHub Actions is not configured yet. A GitHub push
alone currently does not update the running website. Provider keys for payments,
email, SMS and social login are also not configured; testing those integrations
is a separate step. No cron workers have been scheduled yet.

Oracle's **public subnet security list** must allow stateful inbound TCP ports
80 and 443 from `0.0.0.0/0`. The Ubuntu host permits those ports as well. Database
port 3306 and the internal Apache port are not published on the host.


### Admin policy migration (release 2 December 2026)

After building the updated app image and before replacing the running app:

```sh
sudo docker compose run --rm --no-deps app php tools/migrate_settings_policy.php --apply
sudo docker compose up -d app
```

The CLI-only migration archives the existing settings and promotion row under `admin-policy-v1` in `settings_policy_archive`. It preserves environment-backed contact details, combines the former promotion switches, and leaves saved slides and business records intact. Re-running it does not modify data again. Legacy branding/security knobs are ignored by the versioned policy in `app/site_policy.php`, and their write APIs are retired. Keep the archive when rolling back; restore affected values from it together with the previous image.

`APP_DEBUG`, `API_RATE_LIMIT` and `REQUIRE_EMAIL_VERIFICATION` are deployment-owned. Configure message delivery before enabling email verification. A backup-frequency field or an admin-2FA checkbox is no longer displayed; neither was an implemented scheduler/protection. Set up those capabilities through operations rather than treating the removed controls as working features.

Financial tool upgrades require the additive CLI before restarting the app: `docker compose run --rm --no-deps app php tools/migrate_admin_finance_tools.php --apply`. See `docs/admin-financial-tools-rebuild.md` for refund recovery and cash reconciliation behaviour.

Account and coupon tool upgrades also require `docker compose run --rm --no-deps app php tools/migrate_account_access.php --apply` and `docker compose run --rm --no-deps app php tools/migrate_coupon_controls.php --apply` before switching the app container. See `docs/admin-account-coupon-tools.md` for access rules, retained histories and validation.

Staff PIN sessions require `docker compose run --rm --no-deps app php tools/migrate_admin_pin.php --apply` before replacing the app container. Staff will sign in again and create their own personal PIN. See `docs/admin-pin-sessions.md` for the seven-hour absolute deadline, 30-minute lock and recovery rules.

Content/system workflow upgrades require `docker compose run --rm --no-deps app php tools/migrate_admin_content.php --apply` before restarting the app. See `docs/admin-content-system-workflows.md`. Operator backup creation now uses `docker compose exec --user www-data app php tools/backup_database.php --create`; old browser restore/delete and implicit retention actions are retired.

Review/pickup upgrades require `docker compose run --rm --no-deps app php tools/migrate_review_pickup.php --apply` before replacing the app. See `docs/admin-review-pickup-workflows.md`. This also fixes the public business-hours whitelist and in-app campaign status display; existing campaigns are not resent.

Homepage media upgrades require `docker compose run --rm --no-deps --user www-data app php tools/migrate_homepage_media.php --apply` before replacing the app container. See `docs/admin-homepage-media-workflows.md`. The migration retains saved slides/logos, publication state and ordering; legacy destructive upload/delete actions are retired.

Exact-variant return upgrades require `docker compose run --rm --no-deps --user www-data app php tools/migrate_return_lines.php --apply` before replacing the app. Historical requests remain unassigned until inspected; see `docs/exact-variant-returns.md`.

Variant prices and review pictures require `docker compose run --rm --no-deps --user www-data app php tools/migrate_review_images.php --apply` before replacing the app. The additive migration is safe to replay. Review files live in the persistent private `api/data/review_images` directory; back up this directory alongside the database. See `docs/variant-pricing-review-pictures.md`.

Notification interface isolation requires `docker compose run --rm --no-deps --user www-data app php tools/migrate_notification_audiences.php --apply` before replacing the app. Back up first. See `docs/notification-interface-isolation.md` for role-scoped inboxes, conservative historical classification and separate storefront/admin sessions.
