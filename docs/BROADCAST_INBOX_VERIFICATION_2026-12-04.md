# Broadcast preview and inbox verification — 4 December 2026

Read-only inspection of the reported campaign found six matching active accounts, with three opted out of in-app promotions. The published campaign had three unread, undismissed notification rows: two customer notices and one staff/super notice. There was no missing delivery-worker job: in-app broadcasts are inserted atomically during publication. Customer and staff inboxes are intentionally separate even when the same person uses both interfaces.

Changes:

- Preview now reports channel opt-outs and invalid contact details, plus storefront/admin in-app counts. The verification filter reads “All verification levels” rather than implying that it overrides account preferences.
- Reviews explain destination rules, channel exclusions and why selected accounts can be skipped. Historical reviews without the new breakdown retain their recorded totals and show the general routing explanation.
- Storefront notification reads use the shared authenticated request helper, including session renewal and an authenticated retry. Previously a bare fetch could return an empty inbox when the access credential needed renewal.
- The storefront notification drawer now displays announcement titles alongside their messages.

Existing published campaigns and notification preferences were not changed. No broadcasts, email or SMS were sent during diagnosis or verification. An open, unsubmitted preview from before deployment may require a fresh preview because its audience summary format has changed.

Validation: eleven HTTP regression cases cover opt-outs, multi-role publication, correct-interface reads, retry idempotency, authorization and atomic rollback. The browser session test verifies an inbox request renews and retries with the new memory credential. Targeted lint and both production builds passed. Production-build browser checks passed for broadcast preview explanations, reviewed submission/retry, and storefront inbox recovery on focus. Authentication and delivery in browser checks used synthetic API responses.

Deployed runtime revision cfff0ee. Read-only live audience verification reports six matched, three eligible, three in-app opt-outs, two storefront destinations and one admin destination. Both HTTPS pages and their new entry assets return 200; operational health is ok. No production campaign or preference rows were modified.
