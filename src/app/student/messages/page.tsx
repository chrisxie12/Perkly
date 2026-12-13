import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, MessageCircle, UserPlus, Users } from "lucide-react";
import { AreaShell } from "@/components/layout/area-shell";
import { buttonVariants } from "@/components/ui/button";
import { InboxList } from "@/features/chat/components/inbox-list";
import { loadInbox } from "@/features/chat/inbox";
import { countFriendRequests } from "@/features/friends/queries";
import { getMyStudentStatus } from "@/features/students/queries";
import { verificationView } from "@/features/students/status";
import { getFeatureSwitches } from "@/features/platform/switches";

export const metadata: Metadata = { title: "Chats", robots: { index: false } };

export default async function StudentMessagesPage({ searchParams }: PageProps<"/student/messages">) {
  const archivedView = (await searchParams).archived === "1";
  const [status, switches] = await Promise.all([getMyStudentStatus(), getFeatureSwitches()]);
  // Friend chats only when Friends is switched on (off for the pilot).
  const verified = verificationView(status) === "verified" && switches.friends;
  const [items, requests] = await Promise.all([loadInbox(verified, switches.deals), verified ? countFriendRequests() : Promise.resolve(0)]);

  return (
    <AreaShell area="student">
      <div className="max-w-2xl">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h1 className="font-serif text-[2rem] leading-tight font-black tracking-[-0.03em] text-ink-900">Chats</h1>
          {verified && (
            <Link
              href="/student/friends"
              className="press inline-flex min-h-11 items-center gap-1.5 rounded-full bg-blue-900 px-4 text-sm font-bold text-white"
            >
              <UserPlus className="size-4" aria-hidden />
              Find friends
            </Link>
          )}
        </div>

        {requests > 0 && (
          <Link
            href="/student/friends"
            className="mb-3 flex items-center gap-3 rounded-[1.375rem] bg-white px-4 py-3 shadow-[0_2px_10px_rgb(42_15_85/0.08)]"
          >
            <span aria-hidden className="grid size-10 place-items-center rounded-2xl bg-blue-100 text-blue-800">
              <Users className="size-5" />
            </span>
            <span className="min-w-0 flex-1 font-semibold text-ink-900">
              {requests === 1 ? "1 friend request" : `${requests} friend requests`}
            </span>
            <ChevronRight className="size-5 text-ink-600" aria-hidden />
          </Link>
        )}

        {items.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-10 text-center">
            <span className="mb-2 grid size-16 place-items-center rounded-2xl bg-white text-blue-600 shadow-[0_2px_10px_rgb(42_15_85/0.08)]">
              <MessageCircle className="size-7" aria-hidden />
            </span>
            <h2 className="font-serif text-xl font-black">No chats yet</h2>
            <p className="mt-1 max-w-[34ch] text-[0.9375rem] text-ink-600">
              {!switches.deals
                ? verified
                  ? "Message a friend from your school."
                  : "Your chats will appear here."
                : verified
                  ? "Message a friend from your school, or ask a business about a deal from its shop page."
                  : "Ask a business about a deal: open its shop page and tap Chat."}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {verified && (
                <Link href="/student/friends" className={buttonVariants({ size: "sm" })}>
                  Find friends
                </Link>
              )}
              {switches.deals && (
                <Link href="/student" className={buttonVariants({ size: "sm", variant: verified ? "secondary" : "primary" })}>
                  Browse deals
                </Link>
              )}
            </div>
          </div>
        ) : (
          <InboxList items={items} showFriends={verified} showShops={switches.deals} initialFilter={archivedView ? "archived" : "all"} />
        )}
      </div>
    </AreaShell>
  );
}
