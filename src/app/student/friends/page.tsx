import type { Metadata } from "next";
import Link from "next/link";
import { MessageCircle, Search, Users } from "lucide-react";
import { AreaShell } from "@/components/layout/area-shell";
import { getMyOnboarding } from "@/features/onboarding/state";
import { initials } from "@/features/students/app/bits";
import { FriendButton, SocialSettingsForm } from "@/features/friends/components/friend-forms";
import { openFriendChat } from "@/features/friends/actions";
import {
  getSocialSettings,
  listBlockedStudents,
  listFriendChats,
  listFriendRequests,
  listFriends,
  searchClassmates,
} from "@/features/friends/queries";
import { friendsErrorMessage, type Classmate } from "@/features/friends/schemas";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Friends", robots: { index: false } };

const card = "rounded-[1.375rem] bg-white p-4 shadow-[0_2px_10px_rgb(42_15_85/0.08)] sm:p-5";

function Person({ name, sub, children }: { name: string; sub?: string | null; children?: React.ReactNode }) {
  return (
    <li className="flex items-center gap-3 py-3">
      <span
        aria-hidden
        className="grid size-12 shrink-0 place-items-center rounded-full bg-blue-200 font-serif font-black text-blue-900 ring-3 ring-blue-100"
      >
        {initials(name)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-extrabold text-ink-900">{name}</span>
        {sub && <span className="block truncate text-sm text-ink-600">{sub}</span>}
      </span>
      {children && <span className="flex shrink-0 flex-wrap items-center justify-end gap-2">{children}</span>}
    </li>
  );
}

function SearchResult({ c }: { c: Classmate }) {
  const sub = [c.programme, c.level].filter(Boolean).join(" · ") || null;
  return (
    <Person name={c.name} sub={sub}>
      {c.relation === "none" && <FriendButton userId={c.user_id} op="add" label="Add friend" variant="primary" />}
      {c.relation === "requested" && <span className="text-sm font-medium text-ink-600">Request sent</span>}
      {c.relation === "incoming" && <FriendButton userId={c.user_id} op="accept" label="Accept" variant="primary" />}
      {c.relation === "friends" && <span className="text-sm font-bold text-blue-500">Friends</span>}
    </Person>
  );
}

export default async function FriendsPage({ searchParams }: PageProps<"/student/friends">) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 60) : "";
  const [settings, friends, requests, chats, blocked, search, member] = await Promise.all([
    getSocialSettings(),
    listFriends(),
    listFriendRequests(),
    listFriendChats(),
    listBlockedStudents(),
    q.length >= 2 ? searchClassmates(q) : Promise.resolve(null),
    getMyOnboarding().then((o) => Boolean(o?.enabled && o.completed)),
  ]);
  const incoming = requests.filter((r) => r.direction === "incoming");
  const outgoing = requests.filter((r) => r.direction === "outgoing");

  return (
    <AreaShell area="student">
      <h1 className="font-serif text-[2rem] leading-tight font-black tracking-[-0.03em] text-ink-900">Friends</h1>
      <p className="mt-1 mb-4 text-[0.9375rem] text-ink-600">Find people from your school and SHS, and chat with your friends.</p>
      {params.chat === "unavailable" && (
        <p role="alert" className="mb-6 rounded-2xl bg-orange-50 px-4 py-3 font-medium text-ink-900">
          You can only message friends.
        </p>
      )}

      <div className="grid max-w-2xl gap-5">
        <section aria-labelledby="find-h" className={card}>
          <h2 id="find-h" className="font-serif text-xl font-black">
            Find people
          </h2>
          <p className="mt-1 text-sm text-ink-600">Only people who chose to be found by name show up.</p>
          <form
            role="search"
            action="/student/friends"
            className="mt-3 flex h-12 items-center gap-2 rounded-full bg-blue-50 px-4 focus-within:ring-2 focus-within:ring-blue-500"
          >
            <Search className="size-5 text-ink-600" aria-hidden />
            <label htmlFor="friend-q" className="sr-only">
              Search by name or @username
            </label>
            <input
              id="friend-q"
              name="q"
              type="search"
              defaultValue={q}
              minLength={2}
              maxLength={60}
              placeholder="Search by name or @username"
              autoComplete="off"
              className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-ink-600"
            />
          </form>
          {q.length === 1 && <p className="mt-3 text-sm text-ink-600">Type at least 2 letters.</p>}
          {search &&
            (search.error ? (
              <p role="alert" className="mt-3 text-sm font-medium text-red-700">
                {friendsErrorMessage(search.error)}
              </p>
            ) : search.results.length === 0 ? (
              <p className="mt-3 text-sm text-ink-600">No one found for &ldquo;{q}&rdquo;. They may have chosen not to be found by name.</p>
            ) : (
              <ul className="mt-2 divide-y divide-ink-100">
                {search.results.map((c) => (
                  <SearchResult key={c.user_id} c={c} />
                ))}
              </ul>
            ))}
        </section>

        {incoming.length > 0 && (
          <section aria-labelledby="req-h" className={card}>
            <h2 id="req-h" className="font-serif text-xl font-black">
              Friend requests
            </h2>
            <ul className="mt-1 divide-y divide-ink-100">
              {incoming.map((r) => (
                <Person key={r.user_id} name={r.name} sub={r.programme}>
                  <FriendButton userId={r.user_id} op="accept" label="Accept" variant="primary" />
                  <FriendButton userId={r.user_id} op="decline" label="Decline" variant="ghost" />
                </Person>
              ))}
            </ul>
          </section>
        )}

        {chats.length > 0 && (
          <Link href="/student/messages" className={cn(card, "flex items-center justify-between gap-3 font-semibold text-ink-900")}>
            <span>
              Your chats
              {chats.some((c) => c.unread > 0) && (
                <span className="ml-2 rounded-full bg-blue-500 px-2 py-0.5 text-xs font-bold text-white">
                  {chats.reduce((n, c) => n + c.unread, 0)} new
                </span>
              )}
            </span>
            <span className="text-sm text-blue-700">Open Chats</span>
          </Link>
        )}

        <section aria-labelledby="friends-h" className={card}>
          <h2 id="friends-h" className="font-serif text-xl font-black">
            Your friends {friends.length > 0 && <span className="text-ink-600">({friends.length})</span>}
          </h2>
          {friends.length === 0 ? (
            <div className="flex flex-col items-center py-6 text-center">
              <span className="mb-2 grid size-14 place-items-center rounded-2xl bg-blue-100 text-blue-800">
                <Users className="size-7" aria-hidden />
              </span>
              <p className="max-w-[34ch] text-[0.9375rem] text-ink-600">
                No friends yet. Search for someone above, or ask them to search for you.
              </p>
            </div>
          ) : (
            <ul className="mt-1 divide-y divide-ink-100">
              {friends.map((f) => (
                <Person key={f.user_id} name={f.name} sub={[f.programme, f.level].filter(Boolean).join(" · ") || null}>
                  <form action={openFriendChat}>
                    <input type="hidden" name="userId" value={f.user_id} />
                    <button
                      type="submit"
                      aria-label={`Message ${f.name}`}
                      className="grid size-10 place-items-center rounded-full bg-blue-100 text-blue-800 hover:bg-blue-200"
                    >
                      <MessageCircle className="size-5" aria-hidden />
                    </button>
                  </form>
                  <details className="relative">
                    <summary className="grid h-10 cursor-pointer list-none place-items-center rounded-full px-3 text-sm font-semibold text-ink-700 hover:bg-ink-100 [&::-webkit-details-marker]:hidden">
                      More<span className="sr-only"> for {f.name}</span>
                    </summary>
                    <div className="absolute right-0 z-10 mt-1 flex w-48 flex-col items-stretch gap-1 rounded-2xl bg-white p-2 shadow-lift ring-1 ring-ink-200">
                      <FriendButton
                        userId={f.user_id}
                        op="remove"
                        label="Remove friend"
                        variant="ghost"
                        confirm={`Remove ${f.name} from your friends?`}
                      />
                      <FriendButton
                        userId={f.user_id}
                        op="block"
                        label="Block"
                        variant="ghost"
                        confirm={`Block ${f.name}? They won't be able to find you, message you or send you deals.`}
                      />
                      <Link
                        href={`/student/friends/report/${f.user_id}`}
                        className="rounded-full px-4 py-2 text-right text-sm font-semibold text-red-700 hover:bg-red-50"
                      >
                        Report
                      </Link>
                    </div>
                  </details>
                </Person>
              ))}
            </ul>
          )}
          {outgoing.length > 0 && (
            <>
              <h3 className="mt-4 text-sm font-semibold text-ink-600">Waiting for a reply</h3>
              <ul className="divide-y divide-ink-100">
                {outgoing.map((r) => (
                  <Person key={r.user_id} name={r.name} sub={r.programme}>
                    <FriendButton userId={r.user_id} op="remove" label="Cancel" variant="ghost" />
                  </Person>
                ))}
              </ul>
            </>
          )}
        </section>

        <section aria-labelledby="privacy-h" className={card}>
          <h2 id="privacy-h" className="font-serif text-xl font-black">
            Privacy
          </h2>
          {member ? (
            <p className="mt-1 text-sm text-ink-600">
              You chose whether people can find you by name, and whether you&apos;re suggested to schoolmates, when you set up your profile.
            </p>
          ) : (
            <>
              <p className="mt-1 text-sm text-ink-600">Both are off until you turn them on.</p>
              <div className="mt-2">
                <SocialSettingsForm settings={settings} />
              </div>
            </>
          )}
          {blocked.length > 0 && (
            <details className="mt-3 border-t border-ink-100 pt-3">
              <summary className="cursor-pointer text-sm font-semibold text-ink-700">Blocked students ({blocked.length})</summary>
              <ul className="mt-1 divide-y divide-ink-100">
                {blocked.map((b) => (
                  <Person key={b.user_id} name={b.name}>
                    <FriendButton userId={b.user_id} op="unblock" label="Unblock" variant="ghost" />
                  </Person>
                ))}
              </ul>
            </details>
          )}
        </section>
      </div>
    </AreaShell>
  );
}
