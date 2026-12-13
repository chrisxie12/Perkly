import { getFriendsAccess } from "@/features/friends/access";
import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, MessageCircle, Plus, Users } from "lucide-react";
import { HeaderAction, ScreenHeader } from "@/components/student/screen-header";
import { AreaShell } from "@/components/layout/area-shell";
import { InboxList } from "@/features/chat/components/inbox-list";
import { loadInbox } from "@/features/chat/inbox";
import { countFriendRequests } from "@/features/friends/queries";

export const metadata: Metadata = { title: "Chats", robots: { index: false } };

export default async function StudentMessagesPage({ searchParams }: PageProps<"/student/messages">) {
  const archivedView = (await searchParams).archived === "1";
  // Friend chats only when Friends is switched on (off for the pilot).
  const verified = await getFriendsAccess();
  const [items, requests] = await Promise.all([loadInbox(verified, false), verified ? countFriendRequests() : Promise.resolve(0)]);

  const newChat = verified ? (
    <HeaderAction href="/student/friends?tab=friends" label="New chat">
      <Plus className="size-6" strokeWidth={3} aria-hidden />
    </HeaderAction>
  ) : null;

  return (
    <AreaShell area="student">
      <div className="max-w-2xl">
        {items.length === 0 ? (
          <>
            <ScreenHeader title="Chats" actions={newChat} />
            <div className="flex flex-col items-center px-6 py-10 text-center">
              <span className="mb-2 grid size-16 place-items-center rounded-2xl bg-white text-blue-600 shadow-[0_2px_10px_rgb(42_15_85/0.08)]">
                <MessageCircle className="size-7" aria-hidden />
              </span>
              <h2 className="font-serif text-xl font-black">No chats yet</h2>
              <p className="mt-1 max-w-[34ch] text-[0.9375rem] text-ink-600">
                {verified ? "Add a friend, then message them here." : "Your chats will appear here."}
              </p>
              {verified && (
                <Link href="/student/friends" className="press mt-4 rounded-full bg-blue-900 px-6 py-3 font-extrabold text-lime-400">
                  Find people
                </Link>
              )}
            </div>
          </>
        ) : (
          <InboxList
            items={items}
            showFriends={verified}
            showShops={false}
            initialFilter={archivedView ? "archived" : "all"}
            actions={newChat}
          >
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
          </InboxList>
        )}
      </div>
    </AreaShell>
  );
}
