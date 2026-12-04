# Session isolation and encrypted recovery — 4 December 2026

## Storefront sessions

The backend owns each session family. Password sign-in, verified account activation, recovery and OAuth all issue the same session type: seven days absolute, four hours idle. Refresh and status reads preserve both deadlines. Only the authenticated activity endpoint advances idle time, using server time; it cannot revive an expired family. Browser activity reporting ignores hidden pages and synthetic input and is throttled to once a minute. The backend cannot prove that an HTTP activity call came from a human; idle expiry is not a substitute for credential theft protection.

Access credentials remain in memory. Refresh cookies are Secure, HttpOnly, SameSite=Strict and host-only. Isolated production hosts use the __Host- prefix. Old cookie names do not renew isolated sessions. Logout revokes the current family immediately. An additive migration creates storefront_sessions; existing sessions require a fresh sign-in. Admin sessions remain seven hours absolute with a PIN lock after 30 minutes idle.

## OAuth

Authorization state is browser-bound, provider-bound, single use and expires in ten minutes. A separate Secure/HttpOnly/Lax flow cookie permits the top-level provider callback. Both supported providers use S256 PKCE. The final two-minute opaque exchange code is bound to the issuing browser's live refresh family. Another browser cannot consume it. Access tokens are no longer accepted from legacy redirect query parameters or logged in exchange responses. Live provider sign-ins remain unverified because credentials are not configured.

## Admin origin

Target: https://admin.electrocom.130-162-165-148.sslip.io/admin/

The old storefront /admin route redirects to the new host. The admin host serves admin assets and APIs, and rejects storefront content routes. Authenticated APIs enforce the signed interface and expected host; browser API calls must use that host's own origin. A role or X-App-ID header cannot elevate a storefront session. New admin builds use the separate API origin and link back to the storefront explicitly. This cutover requires a fresh admin sign-in.

## Encrypted backup preparation

The user chose to prepare tooling and select the off-site destination later. No off-site upload or schedule is configured. A local encrypted restic repository is a recovery drill, not protection against loss of this server.

Operator files on the server:

- /etc/electrocom-backup/offsite.json: destination unset.
- /etc/electrocom-backup/preparation.json: local drill repository.
- /etc/electrocom-backup/preparation-password: private encryption password, never committed.
- /opt/electrocom-backup-preparation/repository: local encrypted repository.

Use mode 0600 for configuration, credentials and the password. When a destination is chosen, configure S3, SFTP or a rest-server repository and a private credentials file directly on the server. Pin SSH host keys for SFTP. Preserve the encryption password securely outside this server before claiming disaster recovery readiness. Runtime application secrets and infrastructure configuration require separate secure recovery custody; these snapshots cover the database and uploaded files.

Commands after creating a retained database snapshot:

```sh
sudo python3 /opt/electrocom/tools/offsite_backup.py plan --config /etc/electrocom-backup/offsite.json
sudo python3 /opt/electrocom/tools/offsite_backup.py init --config /etc/electrocom-backup/offsite.json
sudo python3 /opt/electrocom/tools/offsite_backup.py backup --config /etc/electrocom-backup/offsite.json
sudo python3 /opt/electrocom/tools/offsite_backup.py check --config /etc/electrocom-backup/offsite.json
sudo python3 /opt/electrocom/tools/offsite_backup.py restore-drill --config /etc/electrocom-backup/offsite.json
```

The destination must be configured before init/backup. The tool pins restic and restore MySQL images by digest, verifies retained SQL checksums and hashes uploaded files. The restore drill decrypts into private temporary storage and restores into a disposable MySQL container with networking disabled. No production database mount or credentials are used by the restore container. The tool does not prune snapshots; define retention before enabling automated deletion. Concurrent writes can occur between the SQL snapshot and media scan; use an operational write pause when an exact cross-resource point-in-time snapshot is required.

The first local drill restored 79 tables and verified all 49 uploads. Production data was untouched. Deployment and post-migration verification are recorded below when completed.

## Verification

The pre-release HTTP suite passed 181 tests (two native-only skips); seven targeted isolation/OAuth/session tests also passed after adding production cookie prefixes. Real-browser checks passed for activity throttling, trusted/visible input, fixed absolute expiry, memory-only tokens, refresh serialization and admin PIN behavior. Synthetic replies were used for browser authentication. Native MySQL rotation and live routing checks are recorded after deployment.

New installations must apply the existing runtime migrations and tools/migrate_storefront_sessions.php --apply after the frozen baseline installer. The baseline SQL intentionally remains unchanged.

## References

- https://www.rfc-editor.org/rfc/rfc9700.html
- https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps
- https://restic.readthedocs.io/en/stable/manual_rest.html

## Deployment verification

Deployed runtime revision f244e66 on 4 December 2026. Both production builds and targeted lint passed. The final HTTP suite ran 182 tests: 180 passed, two native-only skipped. Seven session/origin/OAuth checks passed again after the CLI maintenance exception. The native MySQL test used a disposable database and verified one refresh successor with one rejected replay; only that generated database was removed. The migration ran twice successfully before the live application was replaced.

Twelve live HTTPS checks passed: both hosts respond correctly; the old admin path redirects; storefront, CMS and private paths are excluded from the admin host; wrong-interface sign-in and cross-origin admin requests return 403; unauthenticated status returns 401; same-origin sign-in validation returns the expected 400. These probes did not submit real account passwords.

A fresh post-migration database snapshot was encrypted and checked. The isolated restore recovered **80 tables and 49 uploaded files**, verified checksums and modified no production data. The off-site configuration plan still reports destination_configured=false. Operational health returned ok, with provider delivery intentionally paused for missing configuration.
