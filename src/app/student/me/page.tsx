import type { Metadata } from "next";
import Link from "next/link";
import { Settings, Users } from "lucide-react";
import { AreaShell } from "@/components/layout/area-shell";
import { getUserContext } from "@/lib/auth/session";
import { hasSupabaseEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { getMyOnboarding } from "@/features/onboarding/state";
import { getFeatureSwitches } from "@/features/platform/switches";
import { getFriendsAccess } from "@/features/friends/access";
import { listFriends } from "@/features/friends/queries";
import { getUserPosts } from "@/features/feed/queries";
import { PostCard } from "@/features/feed/components/post-card";
import { MeContent } from "@/features/students/app/me-content";

export const metadata: Metadata = { title: "Profile", robots: { index: false } };

async function schoolName(id: string | null | undefined) {
  if (!id || !hasSupabaseEnv()) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("institutions").select("short_name, name").eq("id", id).maybeSingle();
  return (data?.short_name as string | null) ?? (data?.name as string | null) ?? null;
}

/** A sticker on the cover, as in the Profile design. */
function Sticker({ text, className }: { text: string; className: string }) {
  return (
    <span
      className={cn(
        "absolute rounded-full px-3 py-1 font-serif text-base font-black whitespace-nowrap shadow-[0_4px_0_rgb(0_0_0/0.25)] ring-3 ring-white",
        className,
      )}
    >
      {text}
    </span>
  );
}

/** Profile, as in the design: a sticker-collage cover, your name card, then your posts and settings. */
export default async function ProfilePage({ searchParams }: PageProps<"/student/me">) {
  const params = await searchParams;
  const tab = params.tab === "settings" ? "settings" : "posts";
  const [ctx, onboarding, switches, friendsOn] = await Promise.all([
    getUserContext(),
    getMyOnboarding(),
    getFeatureSwitches(),
    getFriendsAccess(),
  ]);
  const member = Boolean(onboarding?.enabled && onboarding.completed);
  const feedOn = switches.socialFeed && member;
  const [school, friends, posts] = await Promise.all([
    schoolName(onboarding?.institution_id),
    friendsOn ? listFriends() : Promise.resolve([]),
    feedOn && ctx ? getUserPosts(ctx.userId) : Promise.resolve([]),
  ]);
  const name = onboarding?.display_name ?? ctx?.fullName ?? ctx?.firstName ?? "You";
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  const fresher = onboarding?.path === "shs_graduate";
  const line = [onboarding?.username ? `@${onboarding.username}` : null, fresher ? "Fresher" : school].filter(Boolean).join(" · ");

  return (
    <AreaShell area="student">
      <section
        aria-hidden
        className="theme-fixed relative -mx-4 h-[16.75rem] overflow-hidden rounded-b-[2rem] bg-blue-900 sm:-mx-5 md:mx-0 md:mt-0 md:rounded-[2rem]"
      >
        <div className="absolute top-[38px] left-1/2 h-[230px] w-[250px] -translate-x-[45%] rounded-[46%_54%_40%_60%/50%_42%_58%_50%] bg-orange-500" />
        <div className="absolute top-[28px] left-1/2 h-[220px] w-[220px] -translate-x-[48%] rounded-[58%_42%_55%_45%/45%_55%_45%_55%] bg-lime-400" />
        <div className="absolute top-[64px] left-1/2 grid size-[140px] -translate-x-1/2 place-items-center rounded-full border-[5px] border-white bg-[#F6D88A] font-serif text-[3.125rem] font-black text-[#5B3F00] shadow-[0_8px_0_rgb(0_0_0/0.25)]">
          {initials}
        </div>
        {(fresher ? "Fresher" : school) && (
          <Sticker
            text={(fresher ? "Fresher" : school) as string}
            className="top-[70px] left-[8%] -rotate-[10deg] bg-blue-500 text-white"
          />
        )}
        {onboarding?.level && <Sticker text={onboarding.level} className="top-[60px] right-[8%] rotate-[8deg] bg-orange-500 text-white" />}
        {onboarding?.shs_name && (
          <Sticker text={onboarding.shs_name} className="top-[190px] left-[9%] -rotate-[5deg] bg-[#1E5AA8] text-white" />
        )}
      </section>

      <section className="relative z-10 mx-auto -mt-[1.625rem] flex max-w-2xl flex-col gap-2 rounded-[1.75rem] bg-white p-4 shadow-[0_8px_24px_rgb(42_15_85/0.14)]">
        <h1 className="font-serif text-[1.875rem] leading-tight font-black tracking-[-0.03em] text-ink-900">{name}</h1>
        {line && <p className="text-sm text-ink-600">{line}</p>}
        {friendsOn && (
          <p className="text-sm text-ink-900">
            <strong>{friends.length}</strong> {friends.length === 1 ? "friend" : "friends"}
          </p>
        )}
        <div className="mt-1 flex gap-2">
          {friendsOn && (
            <Link
              href="/student/friends"
              className="press flex h-[2.875rem] flex-1 items-center justify-center gap-2 rounded-full bg-blue-900 font-extrabold text-lime-400"
            >
              <Users className="size-5" aria-hidden />
              Friends
            </Link>
          )}
          <Link
            href="/account"
            className="press flex h-[2.875rem] flex-1 items-center justify-center rounded-full border-[3px] border-blue-900 bg-white font-extrabold text-blue-900"
          >
            Edit account
          </Link>
        </div>
      </section>

      <nav aria-label="Profile" className="mx-auto flex max-w-2xl gap-2 px-1.5 pt-3 pb-2.5">
        {(
          [
            ["posts", "Posts", "/student/me"],
            ["settings", "Settings", "/student/me?tab=settings"],
          ] as const
        ).map(([key, label, href]) => (
          <Link
            key={key}
            href={href}
            aria-current={tab === key ? "page" : undefined}
            className={cn(
              "press flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-extrabold",
              tab === key ? "bg-lime-400 text-ink-900" : "bg-blue-100 text-blue-900",
            )}
          >
            {key === "settings" && <Settings className="size-4" aria-hidden />}
            {label}
          </Link>
        ))}
      </nav>

      <div className="mx-auto max-w-2xl">
        {tab === "posts" ? (
          posts.length > 0 ? (
            <div className="flex flex-col gap-3">
              {posts.map((p) => (
                <PostCard key={p.id} post={p} />
              ))}
            </div>
          ) : (
            <p className="px-2 py-6 text-center text-[0.9375rem] text-ink-600">
              {feedOn ? "You haven't posted yet. Tap the + to post." : "Your posts will show here."}
            </p>
          )
        ) : (
          <MeContent withHeader={false} />
        )}
      </div>
    </AreaShell>
  );
}
