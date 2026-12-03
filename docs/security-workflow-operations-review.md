# Security, sessions, workflow and operations review

Scope: the four agreed release areas, reviewed together on 3 December 2026. Live email, SMS and payment-provider delivery/settlement verification is explicitly deferred by the owner. No provider delivery is claimed.

## Security and session changes

- Removed the obsolete standalone authentication endpoint and repaired stock alerts to use the current authentication boundary and the account's own contact details.
- JWT authentication requires HS256/JWT, an integer future expiry and positive integer account ID. Revocation-store failures fail closed. Tokens and raw request headers are no longer written to authentication debug logs.
- Access tokens carry an account authentication version. Password reset/change, administrative access changes, and customer account recovery invalidate older access. Password changes revoke refresh tokens and staff sessions transactionally.
- Storefront renewal is single-flight within a tab and serialized across tabs. A persisted sign-out intent and response epochs prevent late renewal/profile responses from restoring a signed-out or replaced account.
- Customer refresh rotation locks and revalidates the current refresh record, so concurrent reuse cannot mint two successors. Staff renewal retains its session lock and seven-hour absolute ceiling. The mandatory personal PIN still locks staff access after 30 minutes without human activity.
- Logout revokes the presented access credential and bound refresh credential; clearing storefront cookies does not clear staff cookies. Other already-issued customer access tokens expire within their short lifetime; password reset/change invalidates all versions immediately.
- Password-reset and verification challenges use cryptographic random six-digit values, HMAC storage, ten-minute expiry, five failed attempts and one-time transactional consumption. Old plaintext challenges must be reissued. Registration retains its new account ID before any notification insert.
- Atomic fixed-window rate limits use a migrated table, never request-time destructive DDL. Forwarded IP headers are trusted only when explicitly configured behind the deployment proxy, which replaces incoming forwarded values.
- Central API routing applies origin controls, rejects cross-site writes and sends no-store. Invoice downloads use authenticated fetches rather than bearer query strings. Legacy chat media is private. Internal status requires a super administrator. Guest tracking rejects short sequential order numbers and excludes personal address/name/email; the tracking form sends references and email in a POST body.
- OAuth email linking requires provider-verified email and active customer status. Opaque social and report codes lock the entire read-modify-consume operation. External OAuth-provider verification is not claimed.

## Shopping and fulfilment changes

- Canonical product and variant IDs survive modal, cart sync, coupon quote and checkout. Server catalog values determine price and SKU; browser amounts and variant labels have no pricing authority.
- Parent stock is checked against the combined quantities across variant/color lines. Variant reservations use the same pending-order windows as parent reservations. Payment completion deducts parent and selected-variant stock atomically and only once.
- Variant SKU and attribute snapshots are retained on order lines. Picking, invoices and customer tracking display the retained selection. Catalog edits cannot reduce variant stock below active reservations or delete purchased variants.
- Returns now identify individual purchased lines, including multiple variants of one product. Inspectors select the exact line; resellable returns replenish that variant and parent stock once. See [exact-variant returns](exact-variant-returns.md) for historical-request handling and complete journey checks.
- Immediate webhooks and retry workers share the same financial handler. Charges require exact GHS cents and matching ownership; refund retries match the exact request and cannot reverse a final outcome. Stale processing events become eligible for safe retries. Reconciliation uses the same exact currency/amount checks.
- The order-list refund aggregate uses a separate subquery, avoiding multiplication by the number of product lines, and counts only processed refunds.
- Product image and purchase controls remain in the independent left panel. Summary/details remain on the right. Existing picker assignment, inspection, packaging and dispatch gates remain server enforced.

## Operations and recovery

`sudo sh /opt/electrocom/deploy/staging/install_operations.sh` installs bounded, non-overlapping picking, notification, email, webhook and payment workers; hourly expiry cleanup; daily retained database snapshots; five-minute health checks; and log rotation. The earlier picking-only cron entry is replaced.

`tools/run_worker.php JOB` records running/success/failure/configuration-pause state in private persistent storage. Provider-dependent jobs pause when credentials are absent. Missing providers do not consume notification retry budgets and do not become successful deliveries. A killed or stuck worker leaves a stale/running state for health monitoring. No broadcast with an uncertain send outcome is blindly resent.

`tools/operational_health.php --notify` checks worker ages, latest snapshot SHA-256, snapshot age, disk availability and exhausted webhook retries. Issues appear as a throttled in-app notification for active super administrators. Run the same command without `--notify` for diagnostics. No SMS/email alert channel is presumed available.

`python3 tools/restore_drill.py` runs on the deployment host. It checks the latest snapshot hash and gzip stream, refuses database-switching/qualified-live SQL, restores into a random disposable database, compares all table inventories and business row counts (reporting new append-only traffic/security log rows separately), and removes that database in a finally block. The live database is never a restore target. A private `deploy/staging/last_restore_drill.json` records the result. Run against a freshly captured snapshot when writes are quiet; new append-only audit rows are recorded as drift; concurrent business writes can cause the count comparison to fail and require a fresh drill.

Recovery procedure: inspect `operational_health.php`, `/var/log/electrocom-workers.log`, and the private worker status for the affected job. Correct the configuration or underlying error, run the named worker once, and check that the next scheduled run finishes successfully. Do not manually replay uncertain payment/refund/broadcast outcomes before reconciling the provider's exact reference.

Provider environment variables can be supplied to the deployment compose environment. Email providers default to disabled. Configure the verified sender and credentials before enabling any provider. Activation can release previously pending transactional jobs; review pending queues before enabling. Live email/SMS/payment tests remain deferred until the owner resolves their provider setup.

## Validation record

The offline suite exercises actual PHP endpoints against disposable fixtures, including forged totals, ownership, role separation, PIN/session gates, reset exhaustion, revoked credentials, variant reservation/payment replay, returns, refunds and picker inspection. Native MySQL validation checks SQL behavior and separate concurrent session/picking tests. Production-build browser checks use synthetic APIs, not real customer transactions. Hosted probes are read-only. Final counts and deployment/restore results are recorded in the release follow-up.

Security design references: [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) and [OWASP CSRF Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).

## Release verification — 3 December 2026

- Offline endpoint suite: 151 tests, 149 passed, two native-only checks skipped.
- Full MySQL suite before the final shared-handler change: 149 tests, 76 executed/passed, 73 fixture-specific skips; the added charge retry test also passed against MySQL. The shared refund retry test passed in the offline suite.
- Isolated server concurrency: one refresh successor from two simultaneous requests; picker singleton lock and one active task per picker passed. Disposable databases removed.
- Real Chrome/synthetic APIs: staff PIN flows, fixed product purchase panel, picker inspection/packaging, customer timeline, POST tracking privacy, authenticated invoice download, same-/cross-tab renewal, sign-out and account-switch response ordering passed. Both applications built; storefront lint is clean; the existing unused `pinnedMessages` admin warning remains.
- Restore drill at 08:41 UTC: SHA-256 and gzip verified; all 78 tables restored; business row counts matched; four newly appended traffic-log rows recorded as drift. Disposable restore database removed.
- Worker recovery: monitor detected a deliberately failed maintenance status without sending notifications; rerunning the worker restored healthy state. Email/payment jobs remain paused; one pending provider-dependent notification is retained, not marked delivered.
