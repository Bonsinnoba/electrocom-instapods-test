# Security, sessions, storage and performance audit

Date: 3 December 2026. Scope: repository backend, storefront/admin authentication, upload paths, deployment configuration, production dependency locks and bounded read-only checks of the test server. This is a code/configuration audit with regression testing, not a penetration-test certification.

## Fixed in this release

| Priority | Finding | Resolution |
|---|---|---|
| Critical (build tools) | cross-spawn Windows command-injection advisory; Terser source-map disclosure advisory (moderate) | Patched both lockfiles to cross-spawn 7.1.2 and Terser 5.51.4. Production server is Linux; no exploitation was established. |
| High | Storefront JWTs persisted in base64 localStorage; cached identity could populate private UI before server confirmation | Tokens now live only in tab memory. Legacy persisted tokens/profile caches are removed. Reload restores through the HttpOnly refresh cookie and confirms identity. Memory tokens are bound to the browser account-change epoch. Stored display metadata excludes email, address and phone. |
| Medium | Profile-image endpoint trusted browser-provided strings | Reject unsupported data, malformed images and oversized payloads; decode/re-encode to WebP at a 256px maximum edge. |
| Medium | Product/hero/partner raster uploads retained original bytes; generic optimizer lacked decoded-memory limits | JPEG/PNG/WebP uploads are decoded, bounded to 12MP/8,000px per side and estimated memory headroom, stripped by re-encoding, resized within 1920x1920, and encoded as WebP. Animation/video paths remain unchanged. Existing stored assets are not rewritten. |
| Medium | Generic upload filenames depended on supplied extension and output-path discovery warned on missing originals | Random MIME-consistent names, converted-path handling and temporary-file cleanup corrected. |
| Medium | Legacy visitor-statistics endpoint exposed business counts publicly and returned database-error details | Requires staff role and a staff-interface session; errors are generic to callers. |
| Medium | CSRF PHP session used default cookie settings | Strict mode, cookie-only session IDs, Secure/HttpOnly/SameSite=Strict cookies in production. |
| Medium | Cache deserialization allowed class instantiation | Cache readers disable PHP classes and reject malformed file-cache envelopes. This is defense in depth; no remote cache-write exploit was established. |
| Medium | Missing global browser security headers | CSP object/base/frame restrictions, frame denial, nosniff, referrer/permissions policy and HSTS at HTTPS proxy. A full script CSP remains a follow-up. |
| Medium | Request sizes were not bounded at the HTTPS proxy | 24MB edge request limit, consistent with PHP's configured POST limit. |
| Low | Hashed static assets had no explicit cache policy or proxy compression | Vite assets receive one-year immutable caching; HTML revalidates. Caddy negotiates gzip/zstd. Personalized APIs retain no-store. |
| Low | Carousel eagerly loaded several source images | Only the active slide is eager/high priority; others use native lazy loading and async decoding. |
| Low | Stock-subscription controls read obsolete localStorage token keys | Both use the shared authenticated storefront API, including renewal. |

## Remaining risks and recommended order

1. **High — storefront inactivity and absolute deadline.** `verifyRefreshToken()` updates `last_used_at` during background renewal; refresh creates a new seven-day expiry. Therefore the four-hour server guard measures renewal inactivity, not human inactivity, and the stated absolute seven-day ceiling slides. Add a server-owned session family with a fixed login deadline and separate last-human-activity timestamp; polling must not extend activity. The admin's fixed seven-hour session and 30-minute PIN guard already use separate server-owned state and pass their tests.
2. **High — backup resilience.** Local compressed dumps have restrictive permissions and valid checksums, but live checks establish neither encrypted off-site copies nor recovery on a separate server. Configure an encrypted off-site destination and rehearse a restore. A checksum is not a restore test.
3. **Medium — OAuth consistency.** Social login still issues the legacy shared access-token cookie and a two-hour token rather than the password login's app-scoped access/refresh lifecycle. Unify issuance and cookie cleanup, then test with configured OAuth providers. Live provider testing was not performed.
4. **Medium — same-origin admin/storefront.** Signed session audiences and backend roles separate privileges, but both interfaces share a JavaScript origin. A storefront XSS could attempt requests to an already-authenticated admin session. Separate admin hosting onto a different origin, configure its own cookie/CORS rules and repeat session tests. PIN idle locking does not replace origin isolation.
5. **Medium — full CSP and admin editor advisory.** The implemented policy blocks objects, hostile base URLs and framing, but does not restrict scripts. Inventory payment/maps/editor requirements before adding script nonces or hashes. Production npm audit finds two low-severity entries (Quill and react-quill-new) for the Quill HTML-export advisory. CMS input/output is sanitized; review a supported editor upgrade/replacement rather than blindly accepting npm's suggested version change.
6. **Medium — scale and retention.** Catalog endpoints load the full catalog; admin stock summaries perform per-product availability reads. Add cursor pagination, batch availability queries and query-plan/index checks before substantial catalog growth. Add a cleanup journal for catalog media created before failed database writes, which can leave unreferenced files. Define retention for PIN sessions, session/audit logs and old uploads; current security maintenance does not prune every category. Define deletion/retention policy before removing historical records.
7. **Low — media delivery improvements.** Add generated thumbnail/srcset variants and a reversible legacy-image optimization manifest. Audit recorded 49 uploaded files (13,388,799 bytes), six over 500KB, with none over 12MP in that inventory. Consider EXIF orientation handling and video transcoding separately. New-upload compression does not reduce historical media automatically.
8. **Low — deployment resilience.** Set measured container CPU/memory limits, pin deployment image digests and add scheduled lockfile scans plus real-browser backend sign-in smoke checks. Existing UI mocks missed the prior header-case defect; the HTTP regression now covers four header capitalizations through login, PIN, refresh and logout.

## Verification

- PHP HTTP suite: **175 tests, 173 passed, 2 native-only skipped** on disposable SQLite fixtures. Covers ownership/RBAC, session isolation, token revocation, PIN throttling/deadlines, order/payment integrity, uploads, private paths, analytics access and CSRF cookies.
- Browser checks: storefront single-flight/serialized cross-tab refresh, memory-only tokens, stale renewal after sign-out/account switch, cookie restoration retries; notification/settings recovery; product modal accessibility. APIs use synthetic replies.
- Raster tests: 2,400x1,600 generated PNG (53,937 bytes) to 256x171 WebP (978 bytes), preserved alpha, malformed/pixel-bomb rejection, and converted output path. This synthetic reduction is not a forecast for all live photos.
- Cache test: valid arrays remain usable, serialized object wakeup is blocked, corrupted cache data is a miss.
- Targeted storefront lint and production build passed. PHP syntax checks passed.
- Dependency locks, including development packages after patching: storefront **0** npm advisories; admin **2 low** entries; Composer **0** advisories and no abandoned packages at audit time.
- Read-only live baseline: protected status endpoint rejects guests, API data paths are blocked, application source is never executed/served outside routing. PHP 8.4.28, GD/WebP available, 128MB PHP memory limit. A previous private-path request returned SPA HTML, not PHP source; private prefixes now return 404 explicitly.
- Live provider email/SMS/payment/OAuth delivery tests remain deferred. No real purchases or outbound messages were made. No secrets are included in this report.

## Deployment verification

Deployed to the Oracle test environment on 3 December 2026. HTTPS configuration validated before replacement. Live probes confirmed all configured security headers; HTML `no-cache`; hashed JavaScript `immutable` caching with gzip (30,952 transfer bytes / 108,835 decoded bytes); guest analytics/status access returns 401; private app/data/tools paths return 404; declared request bodies above the edge limit return 413. Operational health returned `ok`, with provider delivery still intentionally deferred. No live authenticated customer actions or provider deliveries were used for these probes.

## Reference baseline

- [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
- [OWASP HTML5 Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html)
- [OWASP File Upload Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)
- [Caddy request-body limits](https://caddyserver.com/docs/caddyfile/directives/request_body)
- [cross-spawn Windows command injection](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)
- [Terser source-map disclosure](https://github.com/advisories/GHSA-6jpm-p5cq-9q44)
- [Quill HTML export advisory](https://github.com/advisories/GHSA-v3m3-f69x-jf25)

## Follow-up — 4 December 2026

Session families, OAuth consistency, admin-origin isolation and encrypted recovery preparation are tracked in [the follow-up report](SESSION_ISOLATION_AND_RECOVERY_2026-12-04.md). The off-site destination remains intentionally unset. The scale, historical-media, editor-dependency and deployment-resilience items above remain future work.
