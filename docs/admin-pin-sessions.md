# Staff PIN sessions

Staff sign-in now has a seven-hour absolute lifetime measured from successful password login. Access JWTs retain their short technical lifetime. Token rotation, reload, background polling and PIN unlock never extend the seven-hour deadline. A new password login is required when it expires.

After 30 minutes without interactive activity (five minutes on a password-verified shared-device session), the workspace locks and requires the currently signed-in person's six-digit PIN. Each staff member must create their own PIN before accessing protected tools. Preferences provides PIN change and immediate lock actions. The locked screen also offers password-verified PIN reset. The PIN is a convenience lock and does not constitute a second authentication factor.

## Backend boundary

`admin_pin_sessions` binds signed access JWTs and rotated refresh cookies to one server session. `authenticate()` checks the live session for staff requests regardless of the client App-ID header, including legacy callers that omit a PDO argument. Old staff tokens without a bound session require a new sign-in. Customer sessions retain their existing policy.

Only the dedicated PIN endpoint can inspect or unlock a locked session. User identity comes from the verified token, never a supplied user ID. Server timestamps govern expiry and idle time. The activity endpoint cannot unlock an idle session. Browser event heartbeats are sent from actual interaction; passive requests and token renewal do not record activity.

PINs use the existing Argon2id password-hashing helper and deployment pepper. No plaintext PIN is persisted, logged, returned by APIs, or placed in local storage. Creation/change/reset require the account password, verified through the same pepper-compatible helper used for login. A change increments the credential version and locks that person's other sessions.

Five incorrect PIN/password verification attempts impose a five-minute account-wide cooldown. Attempts serialize on a database row and survive sign-out/new login. Correct verification clears the counter after cooldown. Credential, session and audit changes commit together; failed audit writes leave the workspace locked. Password changes/resets, account access changes and sign-out invalidate associated staff sessions.

Short-lived report download tokens are also bound to the live session. Legacy JWT report downloads use the central authentication guard. This prevents those routes from bypassing PIN locks or revoked access.

The UI conceals and makes the existing workspace inert during the lock, including open dialogs, while keeping React state mounted. Unlock returns to open work. Mutations are not automatically replayed after unlocking. Refreshes serialize across supported browser tabs sharing a cookie, and stale asynchronous auth responses cannot restore a session after sign-out.

## Deployment

Build the new app image, then provision before switching the running container:

    docker compose run --rm --no-deps app php tools/migrate_admin_pin.php --apply
    docker compose up -d app

The CLI is additive and repeatable. It creates PIN credentials, attempt counters, sessions and audit tables. It does not assign PINs or change user passwords. Existing staff must sign in again and personally create a PIN. Never choose a PIN for another user as part of deployment or QA.

The versioned site policy reports 420 minutes and remains outside editable admin settings.

## Validation

The PHP regression run passed 104 checks (102 passed, two native MySQL checks skipped); ten focused PIN checks also passed against the final pepper-aware implementation, including the additional report-download test. The SQLite harness tests HTTP contracts and transaction rollback, not native concurrent InnoDB locking.

The production browser PIN suite checks mandatory setup, leading-zero PINs, idle locking, absence of background activity heartbeats, incorrect PINs, preserved work, Preferences changes, immediate lock, reload, password recovery, mobile layout and sign-out. Existing admin browser suites receive an explicit synthetic server PIN-session status.

Hosted QA uses the known staging test login to verify the mandatory setup gate, seven-hour metadata and protected API rejection. It does not create a PIN for the user or perform business writes.

Policy reasoning follows [OWASP session management guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet) on server-enforced idle and absolute timeouts. The PIN lock adds a usability step within that fixed lifetime; it does not replace password sign-in.

Staff access schedules are enforced separately at password login, refresh, PIN actions and protected requests. Closing revokes affected staff sessions; reopening requires a new sign-in. Super administrators retain recovery access. See `customer-staff-controls.md`.
