import type { Metadata } from "next";
import Link from "next/link";
import { MessageCircle, Users } from "lucide-react";
import { AreaShell } from "@/components/layout/area-shell";
import { HeaderPills, HeaderSearch, ScreenHeader } from "@/components/student/screen-header";
import { getMyOnboarding } from "@/features/onboarding/state";
import { FriendButton, SocialSettingsForm } from "@/features/friends/components/friend-forms";
import { openFriendChat } from "@/features/friends/actions";
import { getSocialSettings, listBlockedStudents, listFriendRequests, listFriends, searchClassmates } from "@/features/friends/queries";
import { friendsErrorMessage } from "@/features/friends/schemas";
import { Avatar } from "@/features/feed/components/avatar";
import { hasSupabaseEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Friends", robots: { index: false } };

type Suggestion = {
  user_id: string;
  display_name: string | null;
  username: string | null;
  match: string;
  level: string | null;
  path: string | null;
};

async function suggestions(): Promise<Suggestion[]> {
  if (!hasSupabaseEnv()) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("people_like_me", { p_limit: 20 });
  return error || !data ? [] : (data as Suggestion[]);
}

function Person({ id, name, sub, children }: { id: string; name: string; sub?: string | null; children?: React.ReactNode }) {
  return (
    <li className="flex items-center gap-3 rounded-[1.375rem] bg-white px-3 py-2.5 shadow-[0_2px_10px_rgb(42_15_85/0.08)]">
      <Avatar name={name} seed={id} size={48} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[0.9375rem] font-extrabold text-ink-900">{name}</span>
        {sub && <span className="block truncate text-[0.8125rem] text-ink-600">{sub}</span>}
      </span>
      {children && <span className="flex shrink-0 flex-wrap items-center justify-end gap-2">{children}</span>}
    </li>
  );
}

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="flex flex-col gap-2">
    <h2 className="px-1 font-serif text-xl font-black text-ink-900">{title}</h2>
    <ul className="flex flex-col gap-2">{children}</ul>
  </section>
);

/** Friends, as in the design: search, then Find people, Requests and My friends. */
export default async function FriendsPage({ searchParams }: PageProps<"/student/friends">) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 60) : "";
  const tab = params.tab === "requests" || params.tab === "friends" ? params.tab : "find";
  const [settings, friends, requests, blocked, search, onboarding, people] = await Promise.all([
    getSocialSettings(),
    listFriends(),
    listFriendRequests(),
    listBlockedStudents(),
    q.length >= 2 ? searchClassmates(q) : Promise.resolve(null),
    getMyOnboarding(),
    suggestions(),
  ]);
  const member = Boolean(onboarding?.enabled && onboarding.completed);
  const incoming = requests.filter((r) => r.direction === "incoming");
  const outgoing = requests.filter((r) => r.direction === "outgoing");
  const fromShs = people.filter((p) => p.match === "same_shs");
  const fromHall = people.filter((p) => p.match !== "same_shs");

  return (
    <AreaShell area="student">
      <ScreenHeader back="/student/me" title="Friends">
        <HeaderSearch action="/student/friends" placeholder="Search by name or @username" defaultValue={q} />
        <HeaderPills
          label="Friends"
          items={[
            { href: "/student/friends", label: "Find people", on: tab === "find" },
            {
              href: "/student/friends?tab=requests",
              label: incoming.length > 0 ? `Requests · ${incoming.length}` : "Requests",
              on: tab === "requests",
            },
            { href: "/student/friends?tab=friends", label: `My friends · ${friends.length}`, on: tab === "friends" },
          ]}
        />
      </ScreenHeader>

      {params.chat === "unavailable" && (
        <p role="alert" className="mb-4 rounded-2xl bg-white px-4 py-3 font-medium text-ink-900">
          You can only message friends.
        </p>
      )}

      <div className="mx-auto flex max-w-2xl flex-col gap-5">
        {tab === "find" && (
          <>
            {q.length === 1 && <p className="px-1 text-sm text-ink-600">Type at least 2 letters.</p>}
            {search &&
              (search.error ? (
                <p role="alert" className="px-1 text-sm font-medium text-red-700">
                  {friendsErrorMessage(search.error)}
                </p>
              ) : search.results.length === 0 ? (
                <p className="px-1 text-[0.9375rem] text-ink-600">
                  No one found for &ldquo;{q}&rdquo;. They may have chosen not to be found by name.
                </p>
              ) : (
                <Section title="Results">
                  {search.results.map((c) => (
                    <Person key={c.user_id} id={c.user_id} name={c.name} sub={[c.programme, c.level].filter(Boolean).join(" · ") || null}>
                      {c.relation === "none" && <FriendButton userId={c.user_id} op="add" label="Add friend" variant="primary" />}
                      {c.relation === "requested" && <span className="text-[0.8125rem] font-bold text-ink-600">Requested</span>}
                      {c.relation === "incoming" && <FriendButton userId={c.user_id} op="accept" label="Accept" variant="primary" />}
                      {c.relation === "friends" && <span className="text-[0.8125rem] font-bold text-blue-500">Friends</span>}
                    </Person>
                  ))}
                </Section>
              ))}
            {!search && fromShs.length > 0 && (
              <Section title={onboarding?.shs_name ? `From ${onboarding.shs_name}` : "From your SHS"}>
                {fromShs.map((p) => (
                  <Person
                    key={p.user_id}
                    id={p.user_id}
                    name={p.display_name ?? `@${p.username}`}
                    sub={p.path === "shs_graduate" ? "Fresher" : p.level}
                  >
                    <FriendButton userId={p.user_id} op="add" label="Add friend" variant="primary" />
                  </Person>
                ))}
              </Section>
            )}
            {!search && fromHall.length > 0 && (
              <Section title="From your hall">
                {fromHall.map((p) => (
                  <Person key={p.user_id} id={p.user_id} name={p.display_name ?? `@${p.username}`} sub={p.level}>
                    <FriendButton userId={p.user_id} op="add" label="Add friend" variant="primary" />
                  </Person>
                ))}
              </Section>
            )}
            {!search && people.length === 0 && (
              <p className="px-1 text-[0.9375rem] text-ink-600">Search for someone by name or @username.</p>
            )}
            <p className="px-1 text-[0.8125rem] text-ink-600">Only people who chose to be suggested or found by name show up here.</p>
          </>
        )}

        {tab === "requests" && (
          <>
            {incoming.length > 0 ? (
              <Section title="Friend requests">
                {incoming.map((r) => (
                  <Person key={r.user_id} id={r.user_id} name={r.name} sub={r.programme}>
                    <FriendButton userId={r.user_id} op="accept" label="Accept" variant="primary" />
                    <FriendButton userId={r.user_id} op="decline" label="Ignore" variant="ghost" />
                  </Person>
                ))}
              </Section>
            ) : (
              <p className="px-1 text-[0.9375rem] text-ink-600">No friend requests right now.</p>
            )}
            {outgoing.length > 0 && (
              <Section title="Waiting for a reply">
                {outgoing.map((r) => (
                  <Person key={r.user_id} id={r.user_id} name={r.name} sub={r.programme}>
                    <FriendButton userId={r.user_id} op="remove" label="Cancel" variant="ghost" />
                  </Person>
                ))}
              </Section>
            )}
          </>
        )}

        {tab === "friends" && (
          <>
            {friends.length === 0 ? (
              <div className="flex flex-col items-center py-6 text-center">
                <span className="mb-2 grid size-14 place-items-center rounded-2xl bg-white text-blue-800 shadow-[0_2px_10px_rgb(42_15_85/0.08)]">
                  <Users className="size-7" aria-hidden />
                </span>
                <p className="max-w-[34ch] text-[0.9375rem] text-ink-600">No friends yet. Find people and add them.</p>
                <Link href="/student/friends" className="press mt-4 rounded-full bg-blue-900 px-6 py-3 font-extrabold text-lime-400">
                  Find people
                </Link>
              </div>
            ) : (
              <Section title="My friends">
                {friends.map((f) => (
                  <Person key={f.user_id} id={f.user_id} name={f.name} sub={[f.programme, f.level].filter(Boolean).join(" · ") || null}>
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
                      <summary className="grid h-10 cursor-pointer list-none place-items-center rounded-full px-3 text-sm font-bold text-ink-700 hover:bg-blue-50 [&::-webkit-details-marker]:hidden">
                        More<span className="sr-only"> for {f.name}</span>
                      </summary>
                      <div className="absolute right-0 z-10 mt-1 flex w-48 flex-col items-stretch gap-1 rounded-2xl bg-white p-2 shadow-lift ring-1 ring-blue-100">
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
                          confirm={`Block ${f.name}? They won't be able to find you or message you.`}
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
              </Section>
            )}
            {!member && (
              <section className="rounded-[1.375rem] bg-white p-4 shadow-[0_2px_10px_rgb(42_15_85/0.08)]">
                <h2 className="font-serif text-xl font-black">Privacy</h2>
                <p className="mt-1 text-sm text-ink-600">Both are off until you turn them on.</p>
                <div className="mt-2">
                  <SocialSettingsForm settings={settings} />
                </div>
              </section>
            )}
            {blocked.length > 0 && (
              <details className="rounded-[1.375rem] bg-white p-4 shadow-[0_2px_10px_rgb(42_15_85/0.08)]">
                <summary className="cursor-pointer text-sm font-bold text-ink-700">Blocked people ({blocked.length})</summary>
                <ul className="mt-2 flex flex-col gap-2">
                  {blocked.map((b) => (
                    <Person key={b.user_id} id={b.user_id} name={b.name}>
                      <FriendButton userId={b.user_id} op="unblock" label="Unblock" variant="ghost" />
                    </Person>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
      </div>
    </AreaShell>
  );
}
