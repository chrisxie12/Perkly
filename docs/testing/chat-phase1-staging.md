# Chat 2.0 phase 1: manual staging checks

Run on staging only, with TEST accounts. Never on production, never with real students or businesses.

## Before you start

1. Open the preview and confirm it uses staging: in DevTools → Network, Supabase requests go to `gzmxqjlyhizvmvywbxhn.supabase.co`, and photo links point at its `chat-photos` bucket.
2. Previews have no email, push or service keys, so no notification is delivered. Notifications are still recorded in staging's database; that's expected.
3. Accounts:
   - **A** and **B**: two verified TEST students who are friends. Verified by an independent authorised reviewer, never by the super admin approving its own account.
   - **C**: a TEST business with a staff login, with a chat with A.
4. Two devices or browsers: an Android phone with Chrome (the same engine as the APK) and a second phone or a desktop browser. The APK points at production, so don't use it here.
5. For Slow 3G and offline tests on Android, use Chrome remote debugging (`chrome://inspect`) → Network → throttling.

Record for each check: pass or fail, device, time, and a screenshot of anything that fails.

## PR 1: room reliability

| # | Check | Steps | Pass when |
| --- | --- | --- | --- |
| 1.1 | Missed messages after a drop | A has the friend chat open. Turn on airplane mode on A. B sends 3 messages, pins one of A's, reacts 👍 to another. Turn airplane mode off. | Within 5 s A shows all 3, once each, in B's order; the pin and the reaction match B's screen. No reload. |
| 1.2 | Coming back to the app | A opens the chat, then locks the phone for 5 minutes. B sends 2 messages. Unlock A. | Both appear without a reload. |
| 1.3 | Typed while offline | A goes offline and sends "offline test". | A sees "Not sent. Tap to retry". After going online and the catch-up, the message is still there, unchanged, until A taps retry; then it sends once. |
| 1.4 | No duplicates on a flaky network | Throttle A to Slow 3G and send 20 short messages quickly. | 20 bubbles on A and on B, and 20 rows in the database (staging SQL editor: count `friend_messages` for the chat in that minute). |
| 1.5 | Same order everywhere | A and B send at the same moment, 5 times. | Both phones show the same order, and it matches `order by created_at, id` in the database. |
| 1.6 | Disappearing messages | Chat set to "After viewing". B sends one; A opens and then leaves the chat. A comes back after B's copy is gone. | The message is gone on both; nothing reappears after a catch-up. |
| 1.7 | Reaction removed while away | B reacts, A sees it. A goes offline; B removes the reaction; A comes back online. | The reaction disappears on A. |
| 1.8 | Messages don't load | In DevTools, block requests to `*/rest/v1/friend_messages*` and open the chat. | "Messages didn't load" with Try again; no empty chat. Unblock and tap Try again: messages show. |
| 1.9 | Photo links renew | Open a chat with photos and leave it open for 25 minutes (screen on). | Photos still show. In Network, photo links have `token=` values that change about every 8–10 minutes. |
| 1.10 | Photo link expired while away | Open a chat with photos, put the phone to sleep for 15 minutes, wake it. | Photos show again within a few seconds (no broken images). |
| 1.11 | Photo retry, one file | A attaches a photo. Go offline right after "Sending…" shows the upload has finished (watch Network for the `storage/v1/object` upload completing), so the send fails. Go online, tap retry. | One message with the photo. In the staging SQL editor, `storage.objects` in `chat-photos` under A's folder for this chat has exactly one new file. |
| 1.12 | "Seen" hidden after a block | In C's chat with A, C blocks A (or A blocks C) while both have it open. | "Seen"/"Sent" under the last message disappears on both sides within a few seconds, with no reload. |
| 1.13 | Nothing else changed | Pins, reactions, replies, emoji, disappearing timer (24h, 12h, after viewing), mute, archive, report. | All behave as before. |

The checks for PR 2 to PR 5 are added to this file in their own PRs.
