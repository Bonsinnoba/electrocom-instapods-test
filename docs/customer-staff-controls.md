# Customer decisions, handover and staff access

## Deployment

Back up the database, build the app image, and run `php tools/migrate_customer_staff_controls.php --apply` before replacing the running app. The migration is repeatable. It provisions access/outreach/handover tables, preserves existing full-shortage refund entitlements, adds per-session idle limits, protects existing handover codes and clears the legacy plaintext column. Weekly access enforcement and immediate closure both default to off. No employee is placed on duty or given a PIN by migration. Simulation orders cannot record real refund payouts.

## Customer replacement decisions

Only independently verified shortages create decisions. Customers can search active catalog products and variants, choose replacement quantities, and review the exact quoted total. Catalog product, variant, color, quantity, stock, price, original paid allocation and tax determine the server quote. The original delivery charge is retained. Replacement quantities must be positive and within the existing quantity or the bounded replacement limit; quotes must fit the money ledger.

The original missing-item credit excludes delivery and includes the purchased discount/tax allocation. A cheaper replacement creates a balance-refund entitlement; an equal-value choice needs no payment; an upgrade requires a verified top-up. The stored order total records gross payments, while refunds remain separately recorded. A balance refund holds fulfilment until the payout is recorded. Stock reservations, expiration, payment replay and identity-change safeguards apply across products and quantities. Replacement goods always return through picking and independent inspection. No silent substitution or automatic unconfirmed payout is performed.

## Outreach

Enabled order email/SMS preferences and usable contact details govern external outreach. The decision link opens an authenticated customer-only page; it does not authorize a choice itself. Initial outreach, one reminder two hours after initial queueing, and four-hour unanswered escalation are deduplicated. Missing contacts/preferences/configuration and failed jobs create supervisor follow-up notices. The worker exposes channel/queue outcomes without claiming a queued or provider-accepted message was read. Unconfigured channels are held for configuration rather than falsely marked sent. Real provider verification remains deferred by the operator.

## Handover codes

The owner reveals a code only after dispatch through Orders or tracking. The six digits are held in React memory and hidden on blur/visibility change, without local storage or URL credentials. Staff endpoints never return the code. The server stores a password hash and AES-GCM ciphertext bound to the order using a purpose-separated application key. Ciphertext exists to allow an authenticated owner to reveal the same live code after reload. New orders leave the legacy plaintext column empty.

Codes expire after 48 hours and the owner can obtain a fresh code on reveal after expiry. Five wrong attempts impose a 15-minute per-order cooldown, in addition to endpoint rate limits. A successful handover atomically consumes the code, records the verifying staff account and clears ciphertext. Staff use the existing authenticated handover verification tool; this release does not add a standalone courier portal. Customer instructions require sharing the code only after receiving the goods.

## Staff access

Super administrators manage Africa/Accra weekly windows, immediate closure and individual inherited/custom windows from Store settings. Windows support overnight work and exclusive closing boundaries. Temporary blocks last at most 30 days; overtime permission lasts at most 24 hours. An individual block wins over overtime; explicit overtime can bypass shop closure. Super administrators retain recovery access. Existing staff-account suspension remains the permanent revocation control.

Changes require a current password, a reason and the expected policy version. Audit and session revocation commit with the policy. The backend checks access at login, renewal, PIN activity/unlock and protected requests. Denial revokes that account's staff sessions. Reopening never resurrects a revoked session. Customer sessions, payment callbacks and service workers remain independent. The picker scheduler excludes staff outside their access windows and releases unacknowledged offers without recording a missed assignment for access closure.

Preferences offers a password-verified five-minute shared-device lock; ordinary sessions retain the existing 30-minute idle lock and seven-hour absolute limit. A workstation still needs an operating-system lock and individual staff credentials. Passkey/MFA enrollment and hardware device approval are separate future work; the PIN and schedules are not represented as MFA.

## Verification

Offline HTTP regression checks cover owned decisions, cross-product and variable-quantity pricing, refund caps/payout gating, outreach deduplication/escalation, private code reveal, attempt limits, code reuse, policy authorization, revocation, overnight boundaries, login/renewal/PIN denial and shared-device timing. Browser checks use synthetic APIs for customer choices, handover and super-admin schedules at phone/tablet/desktop widths. Native loopback MySQL checks exercise transactional rollback, payment replay, access overrides and encrypted handover-code consumption in disposable schemas only.
