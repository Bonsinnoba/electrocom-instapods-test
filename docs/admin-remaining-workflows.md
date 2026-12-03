# Remaining admin workflows

This phase finishes saved carts, staff conversations, personal notifications, financial/activity reporting and the system overview. Picker fulfilment and central security/session management remain separate follow-up phases. Existing seven-hour sessions and inactivity PIN policy are unchanged.

## Saved carts

An inactive cart has not changed for two hours. The backend resolves product names, active discounts and prices against the current catalog, ignoring browser snapshot prices. Values exclude VAT, delivery, coupon/loyalty adjustments and checkout reservation checks. Cleared carts retain the legacy recovered storage marker but never count as proven recovered orders. No recovery email is automatically queued by the cart cron; customer communications belong to the reviewed broadcast tool.

## Staff conversations

Team-channel history and participant-only direct messages use cursor pages of 50 records. Inactive accounts retain readable history but cannot receive new messages. Retries carry the same immutable operation key and payload, so a lost response does not create duplicate messages. A changed retry is rejected. Replies must reference a visible message in the same conversation. Images are validated and newly stored below private `api/data/chat_images`, downloaded through an authenticated participant check. Legacy attachment records are supported; previously shared legacy public URLs are not migrated by this phase.

Pinning is limited to managers in the shared team channel. Removal is limited to the sender, with super-admin moderation of the shared team channel. Both require review, reason and expected version. Removal leaves a tombstone; records/images remain retained. Audit records contain moderation metadata, never the direct-message body. The browser has no destructive history-pruning or automatic email/SMS controls.

## Notification inbox

Every role sees its own inbox; staff do not receive a combined feed of other staff members' notifications. Counts are computed server-side, including notices beyond the first 50. Bulk read is bounded by the reviewed snapshot ID. Dismissal is reversible and preserves the record. Polling pauses while the existing PIN interface is locked. Action toasts are temporary and do not re-display old unread inbox records across every screen. The storefront response remains an array under `data` with additional `meta` pagination fields.

## Reports and overview

Financial reports use UTC dates with an inclusive range of at most 366 days. Confirmed order totals include processing/shipped/delivered/completed states by order creation date and include order-level tax/delivery/discounts. Processed refunds use processing date, falling back to creation date for legacy records, and may relate to orders outside the range. Refund detail uses request creation date and includes unsuccessful/pending requests. These are operational reconciliation figures, not profit or bank-settlement claims.

Detailed exports explicitly cover the current page of 100 rows; daily exports include every day in the selected range. Range summaries carry dates, definitions and snapshot time. Archived CSV downloads use current header authentication, path containment, a 10 MiB limit, credential-fragment redaction and spreadsheet formula neutralization. Audit reports show structured admin actions rather than raw log bodies. The overview links to these reports and manual refresh bypasses the ten-minute analytics cache.

The system overview reports actual current record counts, queue worker states, application filesystem capacity and PHP request memory. It does not claim host health or provider-confirmed delivery. Email/SMS credential presence is distinct from a connection or delivery test.

## Deploy and verification

Take a verified database backup, build the application image, then run `php tools/migrate_staff_workflows.php --apply` as the application user before replacing the app container. It adds only dismissed timestamps, chat removal/version metadata and operation records; it retains existing records and is repeatable. Private chat images persist in the existing data volume.

Run `python tests/regression.py --php PATH/TO/php.exe`, the admin production build/lint, and `node tests/admin_remaining_workflows.mjs`. Browser tests use synthetic APIs and send no real messages or mutate real customer/order data. SQLite endpoint contracts do not establish native MySQL locking behavior. Provider delivery and backup restore drills remain operator follow-ups.
