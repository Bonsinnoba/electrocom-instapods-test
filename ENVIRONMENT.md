# Environment Variables

Every variable `app/config.php` reads, grouped by purpose, with what it does and - for the ones
where getting it wrong has real consequences - why. Copy `api/.env.example` to `api/.env` as a
starting point; this document explains what to actually put in it.

## Security-critical - get these right before anything else

| Variable | What it does | Why it matters |
|---|---|---|
| `JWT_SECRET` | Signs and verifies every session token in the app. | **Must be 64+ random characters.** If this is missing or under 32 characters, `config.php` now refuses to boot the app entirely rather than silently signing tokens with an empty key - that used to be a real, exploitable auth-bypass risk (anyone could forge a valid session for any user). This isn't a theoretical concern: it was found missing this exact protection during a security audit. Generate with something like `openssl rand -base64 64`. |
| `PASSWORD_PEPPER` | An extra secret mixed into every password hash (Argon2id), on top of the per-user salt. | Losing/changing this doesn't lock out existing users outright (`verifyPassword()` falls back to checking without the pepper and flags the account for a rehash), but a real, random value here is what makes the pepper meaningful at all - leaving it as a placeholder defeats its purpose. |
| `DATA_ENCRYPTION_KEY` | Used by `encryptData()`/`decryptData()` for sensitive stored fields. | **If this is empty, `encryptData()` doesn't fail - it silently stores the data as plain, unencrypted text and reports success.** That's a false sense of security, worse than an outright error, because nothing looks wrong. Set a real 32-character key from day one; if you ever set this *after* data was already written with it empty, that older data won't decrypt with the new key (a data-loss trap, not just a security one). |
| `PAYSTACK_SECRET` | Verifies Paystack webhook signatures. | Already correctly fails closed if empty (`paystack_webhook.php` exits immediately) - this is the pattern `JWT_SECRET` was missing and has since been given too. Get your real secret from the Paystack dashboard; don't leave the placeholder in production. |

## Database

| Variable | What it does | Why it matters |
|---|---|---|
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASS`, `DB_NAME` | Standard connection details. | Read from real environment variables at runtime (not committed anywhere) - see `DEPLOYMENT.md` for the specific gotcha with how these get picked up on InstaPods. |
| `DB_SSL` | Enables SSL for the DB connection. | Leave enabled for any managed/cloud database (e.g. Aiven) unless you know otherwise. |
| `DB_AUTO_REPAIR` | **Defaults to `false`.** Gates a large amount of "self-healing schema" logic scattered through the codebase - many files check whether a column/table exists and add it if not, but *only* if this flag is on. | This is easy to miss and matters a lot: if it's off, none of that self-healing runs, meaning the database only works because someone already applied the right schema manually or via migrations - the code's own safety net is switched off. **Recommended: set this to `true`** so schema gaps get patched automatically as endpoints run, rather than silently doing nothing. See `DEPLOYMENT.md`'s "Setting up a fresh database" section for a known gap this flag does *not* cover (`products.status`). |

## File storage

| Variable | What it does | Why it matters |
|---|---|---|
| `STORAGE_DRIVER` | `local` (default) or `s3`/`b2`. Controls where uploaded images actually get written - see `ARCHITECTURE.md` for the full design. | Leave as `local` unless you've actually set up an object-storage bucket and filled in every `STORAGE_*` variable below. If `s3`/`b2` is selected but any of them are missing, the app logs a warning and **safely falls back to local disk** rather than breaking uploads - it won't silently do nothing, but it also won't crash. |
| `STORAGE_ENDPOINT` | S3-compatible API endpoint, e.g. `https://s3.us-west-002.backblazeb2.com`. | Only used when `STORAGE_DRIVER` is `s3`/`b2`. |
| `STORAGE_BUCKET` | Bucket name. | Same. |
| `STORAGE_REGION` | e.g. `us-west-002`. | Same - part of the request signing, must match your bucket's actual region. |
| `STORAGE_ACCESS_KEY` / `STORAGE_SECRET_KEY` | Credentials for the bucket. | Same. Treat these as secrets like any other credential. |
| `STORAGE_PUBLIC_URL` | The base URL images are actually served from, e.g. `https://f002.backblazeb2.com/file/my-bucket`. | This is what the frontend uses to display images - get it from your provider's bucket settings, not guessed. |

Switching `STORAGE_DRIVER` only affects *new* uploads going forward - existing files already on local
disk do not automatically migrate. That's a deliberate, separate decision, not an oversight.

## CORS & image security

| Variable | What it does | Why it matters |
|---|---|---|
| `ALLOWED_ORIGINS` | Comma-separated list of origins allowed to call the API cross-origin, e.g. `"https://your-domain.com,https://admin.your-domain.com"`. | This is the app's real CORS defense - most endpoints route through it. A couple of endpoints (visitor-tracking analytics) intentionally don't use it since they're meant to be called from anywhere; that's a deliberate exception, not a gap. |
| `ALLOWED_IMAGE_BASES` | Comma-separated list of URL prefixes the app will treat as valid image sources. | Prevents arbitrary external URLs being accepted as "product images" etc. |

## Site identity, assets, and business logic

`SITE_NAME`, `SITE_EMAIL`, `PHONE1`, `PHONE2`, `WHATSAPP`, `SITE_LOGO_URL`, `FAVICON_URL` - cosmetic/contact
details shown across the storefront and in emails. `ELITE_THRESHOLD` / `VIP_THRESHOLD` - spend thresholds
(in your currency's base unit) for customer loyalty tiers.

## Email

Covered in full in **[api/email/README.md](api/email/README.md)** - `EMAIL_PROVIDER`, the `EMAIL_*_ENABLED`
toggles, and the SMTP/Mailgun/SendGrid-specific variables. Two worth calling out here specifically:

- **`EMAIL_QUEUE_ENABLED` should stay `true` in production.** Emails go through a queue + cron worker
  (`api/cron_process_emails.php`) rather than sending synchronously during a request.
- If the queue worker's cron isn't actually running, emails will queue up but never send - this is a
  common "why aren't emails going out" cause, and it's a deployment/ops issue, not a code issue.

## SMS (Hubtel)

`SMS_CLIENT_ID`, `SMS_CLIENT_SECRET`, `SMS_FROM`, `SMS_API_URL` - only relevant if SMS notifications are
in use.

## Social login (optional)

`GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`/`GOOGLE_REDIRECT`, `GITHUB_CLIENT_ID`/`GITHUB_CLIENT_SECRET`/`GITHUB_REDIRECT` -
only needed if Google/GitHub sign-in is enabled. Uses `league/oauth2-client` under the hood.

## App-level

`APP_ENV` (`production`/`development`), `APP_URL`, `FRONTEND_URL` - basic environment identity. `APP_ENV`
also affects error display (`display_errors` is forced off in production regardless of PHP's own ini
settings).

## What's genuinely optional vs. what isn't

Everything in the **security-critical** table must be a real value in production - the app will now
refuse to boot without a valid `JWT_SECRET`, and the other three (`PASSWORD_PEPPER`, `DATA_ENCRYPTION_KEY`,
`PAYSTACK_SECRET`) degrade silently rather than loudly if left as placeholders, which is worse. Everything
under **File storage** and **Social login** is genuinely optional and has safe defaults. `DB_AUTO_REPAIR`
has a safe default (`false`) but an actively recommended non-default value (`true`) - see above.
