# Picking, independent inspection and customer progress

The workflow is backend controlled: queued, offered, picking, inspection, correction waiting or stock hold, packaging, ready, dispatched. Payment and delivery statuses remain separate. POS sales completed at the counter bypass this warehouse queue. Existing shipped orders retain their history; no inspection is fabricated for old records.

## Assignment and fairness

A picker explicitly starts a shift and marks availability. Logging in does not constitute availability. A single database row lock serializes queue decisions and mutations, including overlapping workers. Every active picker has at most one offered/accepted picking task. A picker who claims an independent inspection or packages inspected work is also unavailable for new picking assignments until that work is released.

New orders enter only after payment confirmation. Oldest eligible orders are offered first. An open stock exception blocks assignment and progression without creating a quality failure. Corrections return to the original picker before new work when that picker becomes idle; accepted work is not interrupted. Supervisors can reassign to an available idle picker with a reviewed reason. Original assignment history is retained.

Work units equal distinct order lines plus 0.2 per item (quantity contribution capped at 50 per line). Priority compares assigned work units per available hour, with a 15-minute denominator floor. Break time is excluded. Ending and restarting a shift the same day preserves its workload, preventing a priority reset. Forgotten shifts close after twelve hours.

Quality uses the latest 50 independently inspected orders, with a neutral prior and reduced influence below 20 orders. Only supervisor-confirmed attribution affects priority. A confirmed inspection error weighs 0.5, while an attributed customer-facing error weighs 1; multiple findings on the same order do not multiply its quality weight. The priority advantage is capped at 15%. These provisional constants live in code, not in general admin settings. Missed offers are tracked separately: two consecutive unanswered two-minute acknowledgements pause availability until the picker explicitly becomes ready again. A closed/cancelled order does not count as a missed assignment.

## Inspection, packaging and failures

Pickers check every ordered line and enter only the missing quantity (zero by default), then select Finish picking. Submission releases picking capacity. An independent staff member claims inspection, checks each quantity, product/variant and visible condition, then confirms the quality assurance check and selects Finish inspection. Routine review notes are optional. They cannot inspect their own picking. Successful inspectors package the same order. Packaging and manager dispatch are separately confirmed actions. Any change to inspected product/variant/quantity contents invalidates the stored fingerprint; supervisors must reopen inspection before further progress.

Wrong or omitted items create pending findings for a supervisor to investigate and confirm or dismiss with evidence. Customer complaints can also be recorded for separate attribution review; they do not immediately penalize a picker. One order line has one underlying finding, avoiding a wrong replacement being charged again as a missing item. Condition issues trigger correction without automatically becoming wrong/missing-item failures. A reported stock shortage must be verified by that independent inspector before any customer decision is created. A genuine shortage never creates a picker-quality incident. An unverified discrepancy returns for correction.

All mutations carry an actor-bound immutable operation key and expected order version. A lost response can be retried without duplicating assignments, findings or notifications. Decisions, inspection snapshots and supervisor overrides are retained.

## Customer timeline

The shared timeline appears on tracking, the tracking drawer and compact order cards. It distinguishes confirmation, preparation, quality check, packaging, packed, dispatch/collection readiness and delivery/collection. Timestamps come from recorded events. Upcoming milestones have no fabricated timestamps. Corrections remain at Quality check; staff identities, assignment reasons and failure ratings are never projected to the customer. Meaningful milestones create in-app order notices once, with no external email/SMS sending added by this workflow. No unsupported ETA is displayed.

## Deployment and operations

Back up and verify the database, build the new image, run `php tools/migrate_picking_workflow.php --apply` before replacing the application. All changes are additive. Run `php tools/dispatch_picking.php` every minute as the app user, protected by a host flock. This worker enqueues eligible orders, expires unanswered offers and fills idle capacity even when no browser is open. The workspace reports the last completed queue reconciliation. Pickers must mark availability; the migration does not place staff on duty.

Local regressions cover ownership, single capacity, FIFO, capped quality ranking, timeouts, corrections, independent inspection, changed-content gates, stock exceptions and safe retries. Production-build browser checks use synthetic APIs only. Native MySQL helper checks run exclusively in a named disposable QA database and never mutate application orders. General security/session redesign remains separate.

## Verified shortages and customer choices (December 4, 2026)

`php tools/migrate_shortage_workflow.php --apply` must run before deploying the updated app. It creates additive checklist, paid-line, shortage, top-up, and pricing-breakdown tables. The current checkout records its original item, discount, tax, and delivery amounts. Historical orders without a verified original breakdown fail closed: managers must reconcile that breakdown; the system does not guess or allocate delivery charges to missing items.

Only inspector-confirmed missing quantities create customer choices in storefront Notifications. Backend-owned choices include available catalog products and variants, with customer-selected replacement quantities, current prices and applicable tax. The original credit uses the purchased line's actual discount and tax allocation and excludes shipping. Cheaper replacements create a balance refund; equal-value replacements need no payment; higher-value replacements require the difference. Unsuitable or unavailable variants are excluded. The customer can request a refund for missing units instead. See `customer-staff-controls.md` for external outreach, balance-refund holds, staff access hours and handover protection.

Replacement stock is held for 20 minutes. Only a verified provider response with the exact reference, amount, currency, customer and ownership metadata releases a paid replacement. Reservations expire and release stock. A late payment is retained in a separate top-up ledger and flagged for manager/provider refund review; it never releases goods. Refunds against extra top-up funding beyond the original gateway transaction require separate provider review or a recorded cash payout. No automated late-payment payout is claimed. Provider delivery and real-money payment verification remain deferred until credentials are configured.

A replacement reduces only the unavailable original quantity, adds the frozen replacement identity and price, and returns the order to picking and independent inspection. A refund request remains on hold until recorded processed refunds cover the confirmed refund entitlement. Missing original stock is never restocked automatically. Mutations use stable decision keys and the serialized queue lock; payment replays do not duplicate replacement lines or inventory consumption.

Validation includes offline HTTP regressions, production-build worker/customer browser checks at 390/768/1440 pixels, and `tests/shortage_native.php` against an isolated loopback MySQL database. The native test verifies additive migration replay, exact financial allocation, rollback, and payment replay. It refuses application database names. Help screenshots use sample data, never customer account data.
