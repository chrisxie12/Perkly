import type { Metadata } from "next";
import Link from "next/link";
import { Search } from "lucide-react";
import { AreaShell } from "@/components/layout/area-shell";
import { HeaderPills, ScreenHeader } from "@/components/student/screen-header";
import { LiveBell } from "@/components/auth/live-bell";
import { getUserContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getFeatureSwitches } from "@/features/platform/switches";
import { getMyOnboarding } from "@/features/onboarding/state";
import { getCampusEnabled } from "@/features/campus/queries";
import { getFriendsAccess } from "@/features/friends/access";
import { getFeed } from "@/features/feed/queries";
import { PostCard } from "@/features/feed/components/post-card";
import { SocialHome } from "@/features/students/app/social-home";

export const metadata: Metadata = { title: "Home", robots: { index: false } };

/** Home: the feed (For you / My campus), as in the Home design. */
export default async function HomePage({ searchParams }: PageProps<"/student">) {
  const params = await searchParams;
  const view = params.view === "campus" ? "campus" : "for_you";
  const [ctx, switches, onboarding, campus, friends] = await Promise.all([
    getUserContext(),
    getFeatureSwitches(),
    getMyOnboarding(),
    getCampusEnabled(),
    getFriendsAccess(),
  ]);
  const supabase = await createClient();
  const unreadRes = await supabase.rpc("unread_notification_count");
  const unread = typeof unreadRes.data === "number" ? unreadRes.data : 0;
  const member = Boolean(onboarding?.enabled && onboarding.completed);
  const feedOn = switches.socialFeed && member;
  const posts = feedOn ? await getFeed(view) : [];
  const name = onboarding?.display_name?.split(" ")[0] ?? null;

  return (
    <AreaShell area="student">
      <ScreenHeader
        title={
          <span className="font-serif text-[1.875rem] leading-none font-black tracking-[-0.04em]">
            perqly<span className="text-lime-400">.</span>
          </span>
        }
        actions={
          <>
            {friends && (
              <Link
                href="/student/friends"
                aria-label="Find people"
                className="grid size-11 place-items-center rounded-2xl hover:bg-white/10"
              >
                <Search className="size-6" aria-hidden />
              </Link>
            )}
            {ctx && <LiveBell userId={ctx.userId} initialUnread={unread} href="/student/notifications" onDark />}
          </>
        }
      >
        {feedOn && (
          <HeaderPills
            label="Feed"
            items={[
              { href: "/student", label: "For you", on: view === "for_you" },
              { href: "/student?view=campus", label: "My campus", on: view === "campus" },
            ]}
          />
        )}
      </ScreenHeader>

      {feedOn ? (
        posts.length > 0 ? (
          <div className="mx-auto flex max-w-2xl flex-col gap-3">
            {posts.map((p) => (
              <PostCard key={p.id} post={p} />
            ))}
          </div>
        ) : (
          <div className="mx-auto flex max-w-md flex-col items-center px-6 py-10 text-center">
            <p className="font-serif text-2xl font-black text-ink-900">
              {view === "campus" ? "Nothing from your campus yet" : "No posts yet"}
            </p>
            <p className="mt-1 text-[0.9375rem] text-ink-600">Be the first. Tap the + to post something or start a poll.</p>
            <Link href="/student/new" className="press mt-4 rounded-full bg-lime-400 px-6 py-3 font-extrabold text-ink-900">
              New post
            </Link>
          </div>
        )
      ) : (
        <SocialHome name={name} campus={campus.posts} friends={friends} />
      )}
    </AreaShell>
  );
}
