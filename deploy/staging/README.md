# Oracle staging preparation

This is the new container deployment path. The older InstaPods procedure in
`DEPLOYMENT.md` does not apply to this build: both frontends are built inside the
image, and local `.env`, vendor, uploads and old public bundles are excluded.

**Readiness:** the consolidated fresh-database baseline and installer have passed
native MySQL integration tests, including checkout and picker/pickup handoff.
Database initialization is an explicit one-time step below. A green MySQL
container health check proves connectivity, not application schema readiness.
Compose configuration validation passed locally. The first full image build was
stopped during dependency downloads/extraction because of local resource
contention; image build, Apache routing and container runtime tests are pending.

## Configuration

On the VM, install Docker Engine and the Compose plugin, then work from this
directory. Copy `.env.example` to `.env`, restrict permissions to the owner, and
fill every blank secret with a different random value. Generate each value with
`openssl rand -hex 32`. Keep the password pepper and encryption key stable after
creating users/data. Set the domain and APP_URL to the registered DuckDNS name.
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
