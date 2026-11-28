# ElectroCom

A PHP + React e-commerce platform: a REST API backend, a customer-facing storefront, and a staff admin panel.

```
/
├── api/            PHP endpoints - the files a URL actually reaches (orders.php, login.php, ...)
├── app/            PHP library code - db.php, security.php, config.php, vendor/, etc.
│                   Never reachable by URL on any host, by design (see ARCHITECTURE.md)
├── storefront/     Customer-facing React app (Vite)
├── admin-panel/    Staff-facing React app (Vite)
├── public/         Built frontend output lives here for deployment (public/ and public/admin/)
└── ElectrCom_Development_Log.docx   Historical log of features/decisions as they were made - not a
                                     setup guide, kept separately, appended to over time
```

**Why `api/` and `app/` are separate:** this wasn't always the layout. It changed after a security
review found that `db.php`, `security.php`, `config.php`, and similar files were sitting directly in
the web-servable `api/` folder, reachable by anyone who requested them by URL - protected only by an
`.htaccess` rule that turned out to likely not be enforced at all (see `ARCHITECTURE.md` for why).
Everything in `app/` is a plain PHP library file, never meant to be hit by URL, and now physically
cannot be regardless of server config. Everything actually callable by the frontends stays in `api/`.

## Documentation map

- **[ENVIRONMENT.md](ENVIRONMENT.md)** - every environment variable, what it does, and why it matters.
  Read this before configuring a new environment.
- **[DEPLOYMENT.md](DEPLOYMENT.md)** - step-by-step deploy procedure, and the specific things that have
  gone wrong before and are worth checking every time.
- **[ARCHITECTURE.md](ARCHITECTURE.md)** - how the pieces fit together: the `api/`/`app/` split, the
  self-healing schema pattern (and its real gotchas), the picker/pickup order-fulfillment flow, and
  the object-storage abstraction for uploads.
- **[api/email/README.md](api/email/README.md)** - the email engine specifically (SMTP/Mailgun/SendGrid,
  the queue worker, templates).

## Quick start (local development)

**Backend:**
1. PHP 8.1+, MySQL 8.4 (the verified database target), Composer.
2. `composer install` (installs into `app/vendor/`, not the repo root - see `composer.json`).
3. Copy `api/.env.example` to `app/.env` and fill in real values - see `ENVIRONMENT.md` for what each one does and which ones are actually required to boot. Run Composer from the repository root; its single manifest installs dependencies into `app/vendor/`.
4. Create an empty MySQL 8.4 database and use `php tools/install_database.php --database=NAME`
   with explicit process `DB_*` variables. See `DEPLOYMENT.md` for the exact setup.
   Do not replay historical migrations after the current baseline installer.
5. `php -S localhost:8000 index.php` (the built-in server needs `index.php` as its router - it's the
   same file the real deployment uses to route `/api/*` requests, so this matches production routing).

**Frontends:**
```bash
cd storefront && npm install && npm run dev     # or admin-panel
```

## Production deployment

See **[DEPLOYMENT.md](DEPLOYMENT.md)** - this covers the actual procedure, including the parts that
are easy to get wrong (frontend builds happen locally, not on the server; Composer's vendor
directory setting matters; a couple of specific things to verify after every deploy).
