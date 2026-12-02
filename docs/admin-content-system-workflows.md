# Broadcast, content and system workflows

This phase rebuilds broadcast composition/recovery, queue reporting, CMS draft publication/revisions and system log/backup inspection using the shared admin tools.

## Broadcasts

Staff compose plain text and select channels explicitly. Managers/marketing staff can target customers; super administrators can also target supported staff roles. Only active accounts with the relevant notification preference and a valid contact are eligible. In-app notices are created only when that channel is selected. Email/SMS channels require configured provider credentials; deployment configuration is not an admin-panel toggle.

The backend saves a 15-minute audience preview with a payload, counts and audience hash. Queueing requires review, checks the preview belongs to the actor and recomputes the audience under row locks. Changed membership, addresses or preferences require a fresh preview. One preview can queue only once: retries return the already-queued result. Queue records and selected in-app notifications commit atomically. Recent review history recovers uncertain responses without blindly resending. Each review supports up to 1,000 matching accounts.

The delivery worker uses a database advisory lock to avoid overlapping worker instances. Before a broadcast attempt it checks current recipient status, address and preferences again. It records an unconfirmed/failed state before contacting a provider, so a worker crash does not leave the same broadcast pending for automatic retransmission. Confirmed worker success clears the prior error and marks the job sent. An uncertain broadcast outcome requires provider review. Existing transactional retry behavior is retained.

Reports distinguish pending, worker-sent and failed/unconfirmed outcomes. They do not claim inbox delivery, opens or notification reading. They inspect the latest 2,000 queue rows within the selected period and disclose truncation. Marketing sees its own campaigns. Queue inspection masks contacts; managers cannot inspect private staff campaigns. The old bulk-retry API is retired.

## CMS

Saving creates a separate server-sanitized draft; live content stays unchanged. Publishing requires review of a saved, nonempty draft. Row versions reject conflicting saves and actions. Required policy URLs cannot be renamed or unpublished. Custom pages can be unpublished while retaining content and history. Hard deletion is retired.

Every mutation records its prior snapshot in the same transaction. Restoring a revision creates a draft and requires a later publication review. New-page revisions with no prior state are not restorable. The server permits a limited rich-text tag/attribute set, validates link/image URLs and restricts video embeds to known HTTPS hosts. The storefront retains its DOMPurify layer. Public CMS responses expose only published live fields, never drafts or revision metadata.

## System operations

Operational logs support server filtering, cursor pagination, inspected details and export of loaded rows. Credential-like URL parameters and JWTs are redacted. Browser log-wiping and per-day deletion are retired.

Backup inventory reports actual retained files. Download requires super access, an unlocked PIN session and account-password verification; it uses an authenticated response rather than a token-bearing URL. Unreadable operator-owned files cannot be downloaded. File presence is not presented as proof of a tested restoration.

Creation uses `tools/backup_database.php --create`, preferably as the web-service user so private files are readable through the authenticated inventory. The CLI streams a consistent dump to a private gzip file, writes a SHA-256 companion and removes temporary credential/partial files on failure. Passwords are placed in a mode-0600 temporary defaults file rather than process arguments. Scheduled creation delegates to this CLI. It does not silently prune older backups or upload them off-site. Browser database restoration and backup deletion are retired; restoration requires an operator-reviewed drill against an isolated database before touching live data.

## Provision and verify

After building the new image, before switching the app:

    docker compose run --rm --no-deps app php tools/migrate_admin_content.php --apply
    docker compose up -d app

The repeatable additive migration creates broadcast reviews and CMS revision tables, adds draft/version fields and provisions the operational log table. Existing published content is retained.

Operator snapshot command:

    docker compose exec --user www-data app php tools/backup_database.php --create

A restore drill is a separate operation; this change does not perform a live restore.

PHP endpoint tests cover previews, role/channel restrictions, changed audiences/preferences, replay, rollback, CMS drafts/publication, sanitizer rules, policy protection, revisions, queue privacy, log redaction and retired destructive actions. The backup CLI failure test verifies cleanup without contacting any database. Browser tests use synthetic APIs for all writes, including uncertainty recovery, content publication and restoration. Hosted QA performs schema/readonly checks and preserves personal PIN setup; no campaign is sent and no live content is published as a test.

Verified locally: 118 PHP endpoint checks (116 passed, two native MySQL checks skipped), the new production-build content/system browser suite, and an admin build. Admin lint reports no errors and nine existing warnings. Native row-lock concurrency, provider delivery and a database restore are outside those local checks.
