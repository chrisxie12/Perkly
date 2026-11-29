# Chat between students and businesses

- A student taps **Chat** on a shop page. That opens (or reopens) one conversation per student and business (`start_conversation`).
- Text only, up to 1,000 characters a message, 20 messages a minute per person.
- On the business side, **owners and managers** read and reply (owners need two-factor, as for all business management). Cashiers don't see chats.
- The business can **block** a student from writing again, and unblock them. Both are audited.
- New messages arrive live (Supabase Realtime on `public.messages`, filtered by RLS).
- Notifications use the **Messages** category: one per burst (when the other side spoke last, or after 10 quiet minutes). Push is on by default; email is off.
- Call and WhatsApp buttons use the shop's own phone and WhatsApp numbers, from the shop page and the chat header.
- Students see the shop's name; the shop sees the student's name. Phone numbers are never shared through chat.

Code: `supabase/migrations/20261114090027_chat.sql`, `src/features/chat/`, `src/app/student/messages/`, `src/app/merchant/messages/`. Tests: `supabase/tests/024_chat_test.sql`.

## Keeping a chat in step (Chat 2.0, phase 1)

Applies to business chats and friend chats alike (`src/features/chat/room/`).

- **Catch-up.** Realtime can miss messages: while the phone sleeps, while the connection drops, or between the page loading and the live channel opening. Each time the channel (re)subscribes, the app comes back to the foreground, the browser goes back online or a page is restored from the back/forward cache, the room asks `syncRoom` for messages after the newest one it shows and the current state of the newest 200 (which still exist, pins, expiry, reactions, the other person's read time). One catch-up runs at a time, at most every 2 seconds. More than 100 missed messages swaps in the newest 100 rather than leaving a gap.
- **One merge for everything.** Initial load, realtime, catch-up and send results all go through `mergeMessages` (`sync.ts`): keyed by id, ordered by `created_at` then `id`. Messages still sending or not sent (`temp-` ids) are never touched by a catch-up and stay after the confirmed ones. The server's state wins for pins and reactions except where this device is still waiting on its own change. "Seen" never goes backwards.
- **Offline.** Every server action the room waits on goes through `reach()`: a network failure becomes "not sent", never an error page. Messages that definitely failed are kept in this tab's `sessionStorage` (per person and chat, text only) so they survive a full page reload, which Next.js can do on a patchy connection; messages still sending are never stored, so a retry can't duplicate one.
- **Errors.** A chat whose messages fail to load shows "Messages didn't load" with Try again, never an empty chat, and isn't marked read.
- **Photo links** last 10 minutes (`PHOTO_URL_SECONDS` in `photo-links.ts`) and are renewed before they expire, when an image fails to load and after a catch-up. Every link is made as the signed-in person, so Storage's read rule decides each time; never with a service key. A refused photo shows "Photo unavailable".
- **Photo retries.** A message's upload path is made once. A retry after a failed send reuses the uploaded file; "already exists" counts as uploaded; if the send says `photo_invalid`, the photo is uploaded once more to a new path.
- **"Seen"** isn't shown across a block, either way.

Manual staging checks: `docs/testing/chat-phase1-staging.md`. Tests: `tests/chat-sync.test.ts`, `tests/chat-photo-links.test.ts`, `tests/chat-room-load.test.ts`.
