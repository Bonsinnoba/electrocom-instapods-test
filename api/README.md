# API

This folder contains only endpoint files - the ones a URL actually reaches (`orders.php`,
`login.php`, `get_products.php`, and so on). Library code (`db.php`, `security.php`, `config.php`,
`vendor/`) lives one level up in `app/` and is never reachable by URL. See `../ARCHITECTURE.md` for
why, and `../ENVIRONMENT.md` / `../DEPLOYMENT.md` for configuration and setup.

## Endpoint conventions

- Every endpoint starts by requiring what it needs from `app/`, e.g. `require_once __DIR__ . '/../app/db.php';`.
- Most endpoints require staff auth via `requireRole(['role1', 'role2'], $pdo)` (from `app/security.php`) -
  a handful (`login.php`, `register.php`, `get_products.php`, `track_order.php`, and similar
  genuinely-public ones) are intentionally open.
- Endpoints that do real database writes generally use an explicit `beginTransaction()`/`commit()`
  around the operation, with a guarded `rollBack()` in the catch block. If you add a new one and it
  also calls `logger()`, see `../ARCHITECTURE.md`'s note on the self-healing schema pattern - it's
  been the source of one real, subtle bug already.

## Notable subfolders

- `email/` - the email engine (`EmailEngine.php`, templates). See `email/README.md`.
- `migrations/` - versioned SQL migrations. See `../DEPLOYMENT.md`'s "Setting up a fresh database"
  section before assuming these apply cleanly in order on their own.
- `data/` - JSON cache/settings files, not PHP. Deliberately stayed here rather than moving to `app/`
  during the security restructuring (see `../ARCHITECTURE.md`) since it's not executable code.
- `uploads/` - local-disk file storage target (symlinked from `public/uploads`). See
  `../ARCHITECTURE.md`'s note on the storage abstraction if you're touching upload handling.

## Cron jobs

Several files (`cron_*.php`) are meant to run on a schedule, not be hit by a browser - e.g.
`cron_process_emails.php` (the email queue worker, see `email/README.md`),
`cron_expire_missing_item_confirmations.php`, `cron_reconcile_payments.php`. Check each file's own
header comment for its intended schedule before wiring up a cron entry.
