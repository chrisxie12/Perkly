import type { Metadata } from "next";
import Link from "next/link";
import { BadgeCheck, Bell, CalendarDays, GraduationCap, MessageCircle, Settings, Tag, User, Users, type LucideIcon } from "lucide-react";
import { AreaShell } from "@/components/layout/area-shell";
import { PushToggle } from "@/features/account/components/push-toggle";
import { SubmitButton } from "@/features/auth/components/submit-button";
import { markNotificationsRead } from "@/features/account/actions";
import { getNotifications } from "@/features/redemptions/queries";
import { notificationGroup, type NotificationGroup } from "@/lib/notifications/style";
import { getVapidPublicKey } from "@/lib/notifications/vapid";
import { cn } from "@/lib/utils";
import { ago } from "@/features/students/app/format";

export const metadata: Metadata = { title: "Notifications", robots: { index: false } };

type Item = Awaited<ReturnType<typeof getNotifications>>[number];

const ICON: Record<NotificationGroup, { icon: LucideIcon; tile: string }> = {
  chat: { icon: MessageCircle, tile: "bg-blue-100 text-blue-800" },
  deal: { icon: Tag, tile: "bg-orange-100 text-orange-700" },
  verified: { icon: BadgeCheck, tile: "bg-green-100 text-green-800" },
  booking: { icon: CalendarDays, tile: "bg-amber-100 text-amber-800" },
  campus: { icon: GraduationCap, tile: "bg-amber-100 text-amber-800" },
  account: { icon: User, tile: "bg-blue-100 text-blue-800" },
  general: { icon: Bell, tile: "bg-blue-100 text-blue-800" },
};

function look(kind: string) {
  if (kind.startsWith("friend.") && kind !== "friend.share") return { icon: Users, tile: "bg-blue-100 text-blue-800" };
  return ICON[notificationGroup(kind)];
}

function Row({ n }: { n: Item }) {
  const { icon: Icon, tile } = look(n.kind);
  const unread = !n.read_at;
  const body = (
    <span
      className={cn(
        "flex items-start gap-3 rounded-[1.375rem] p-3 text-left",
        unread ? "bg-white shadow-[0_4px_14px_rgb(42_15_85/0.1)]" : "bg-white/55",
      )}
    >
      <span aria-hidden className={cn("grid size-11 shrink-0 place-items-center rounded-2xl", tile)}>
        <Icon className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[0.9375rem] leading-snug font-bold text-ink-900">{n.title}</span>
        {n.body && <span className="mt-0.5 block text-sm leading-snug text-ink-700">{n.body}</span>}
        <span className={cn("mt-1 block text-xs", unread ? "font-bold text-blue-500" : "text-ink-600")}>{ago(n.created_at)}</span>
      </span>
      {unread && <span className="mt-1.5 size-2.5 shrink-0 rounded-full bg-blue-500" aria-label="New" />}
    </span>
  );
  if (n.link)
    return (
      // Through /open so tapping marks it read. No prefetch: that would mark it read on sight.
      <Link href={`/account/notifications/open/${n.id}`} prefetch={false} className="press block rounded-[1.375rem]">
        {body}
      </Link>
    );
  if (unread)
    return (
      <form action={markNotificationsRead}>
        <input type="hidden" name="id" value={n.id} />
        <button type="submit" className="press block w-full rounded-[1.375rem]">
          {body}
        </button>
      </form>
    );
  return body;
}

export default async function StudentNotificationsPage() {
  const items = await getNotifications();
  const fresh = items.filter((n) => !n.read_at);
  const earlier = items.filter((n) => n.read_at);
  return (
    <AreaShell area="student">
      <div className="max-w-2xl">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h1 className="font-serif text-[2rem] leading-tight font-black tracking-[-0.03em] text-ink-900">Notifications</h1>
          <div className="flex items-center gap-1">
            {fresh.length > 0 && (
              <form action={markNotificationsRead}>
                <SubmitButton size="sm" className="rounded-full bg-blue-900 text-white hover:bg-blue-800">
                  Mark all read
                </SubmitButton>
              </form>
            )}
            <Link
              href="/account/notifications/settings"
              aria-label="Notification settings"
              className="grid size-11 place-items-center rounded-full text-ink-700 hover:bg-blue-100"
            >
              <Settings className="size-5" aria-hidden />
            </Link>
          </div>
        </div>
        <div className="mb-4 empty:hidden">
          <PushToggle vapidPublicKey={getVapidPublicKey()} compact />
        </div>
        {items.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-10 text-center">
            <span className="mb-2 grid size-16 place-items-center rounded-2xl bg-white text-blue-600 shadow-[0_2px_10px_rgb(42_15_85/0.08)]">
              <Bell className="size-7" aria-hidden />
            </span>
            <h2 className="font-serif text-xl font-black">Nothing yet</h2>
            <p className="mt-1 max-w-[34ch] text-[0.9375rem] text-ink-600">Friend requests, messages and campus updates show up here.</p>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {fresh.length > 0 && <h2 className="mt-1 px-1 text-sm font-extrabold text-ink-600">New</h2>}
            <ul className="flex flex-col gap-2">
              {fresh.map((n) => (
                <li key={n.id}>
                  <Row n={n} />
                </li>
              ))}
            </ul>
            {earlier.length > 0 && <h2 className="mt-3 px-1 text-sm font-extrabold text-ink-600">Earlier</h2>}
            <ul className="flex flex-col gap-2">
              {earlier.map((n) => (
                <li key={n.id}>
                  <Row n={n} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </AreaShell>
  );
}
