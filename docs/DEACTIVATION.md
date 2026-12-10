# Pausing Deals, bookings, partner review and billing

Perqly is becoming a chat and social app. Deals (with the Pass, redemption, merchant tools and student–business chat), bookings and partner (SRC) review can be paused with switches; merchant billing can be paused and resumed. Nothing is deleted: turning a switch back on restores the feature exactly as it was.

Every step below in production needs its own approval first. Releasing the migrations changes nothing: both new switches ship on, and billing is untouched until someone runs a pause.

## The switches

| Switch                         | Off means                                                                                                                                                                                         | Database check                                                                                                                                                   |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pilot.deals_enabled`          | No deals, Pass or Scan for students; the business area shows a paused notice; business chats leave the Chats list and their threads are read-only. Staff Deals pages stay, under "Paused: Deals". | `private.offer_is_live` is false; every Deals action raises `feature_paused` (list in the migration `20261211090100_deals_pause.sql`)                            |
| `pilot.bookings_enabled`       | No booking screens. Cancelling an existing booking still works.                                                                                                                                   | Booking actions raise `feature_paused`                                                                                                                           |
| `pilot.partner_review_enabled` | School partners see a paused notice and reach no application, document or decision. Perqly staff keep reviewing.                                                                                  | `private.partner_role` returns nothing, which closes `can_review_institution`'s partner branch, the four reviewer-management functions and four partner policies |

Change them in **Admin → Settings → Pilot features** (super admin with two-step verification). Each change is in the audit log as `platform.setting_changed`.

A switch reads as on only when its stored value is the number 1. A missing or malformed value reads as off, and the app treats a failed read as off.

**One limit:** switching partner review off stops new document links at once, but a link issued in the last 5 minutes keeps working until it expires (accepted on 10 Dec 2026).

**Support staff** never see raw ID numbers or documents. They use the masked `support_application_summary` (status, school, dates, whether documents are there, last 2 characters of the ID number), audited and limited to 60 lookups an hour.

## Billing: pause, extend, resume

Billing is switched off and on only through these three steps; the fee form can't do it. Each step is one database function, super admin with two-step verification, audited.

1. **Pause billing** (`admin_pause_billing`). Refused while any payment is still pending with Paystack; settle it first. It switches billing off, lifts holds, and records every business's status, free month and paid cover at this moment. That moment is the start of the pause (P).
2. **Extend cover and close the pause** (`admin_extend_cover`), when Deals come back. For every business approved at P, it restores the cover it had at P from now, plus every month paid during the pause, then closes the pause. Businesses suspended at P are not extended. All or nothing: if it fails, no business changes and the pause stays open.
3. **Resume billing** (`admin_resume_billing`). Refused while a pause is open, so it can only follow a successful extension. Needs a fee above zero.

Records: `private.billing_pauses`, `private.billing_pause_snapshots`, `private.cover_extensions` and `private.billing_resumptions`. Closed pauses and every snapshot, extension and resumption are permanent; only one pause can be open.

A payment Paystack confirms during the pause is still recorded once and adds its month after the cover at that time; the extension then counts it from P.

## When a step fails

| What happened                          | What to do                                                                                                                 |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Pause refused: a payment is pending    | Wait for Paystack to settle it (or for the return page or webhook to record it), then pause again                          |
| Pause refused: a pause is already open | Extend cover to close it first                                                                                             |
| Extension failed part-way              | Nothing was changed. Fix the cause (the error is in the message and the logs) and run it again                             |
| Resume refused: a pause is open        | Extend cover first                                                                                                         |
| A feature was switched off by mistake  | Switch it back on in Admin settings; it returns at once                                                                    |
| A database change is faulty            | A reviewed forward migration restores the previous functions (prepared on branch `deactivation-rollback`); history is kept |

## Tests

- pgTAP: `051_feature_switches`, `052_deals_pause`, `053_partner_review_pause`, `054_review_roles`, `055_billing_pause`.
- `scripts/db/concurrency-test.sh`: two real sessions race to pause and to extend (CI database job).
- CI storage job: `tests/integration/verification-links.test.ts` against real Storage.
- Vitest: `deactivation-routes`, `deactivation-actions`, `paystack-webhook`.
