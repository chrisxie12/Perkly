import * as React from "react";
import { getUserContext } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { LiveBell } from "@/components/auth/live-bell";
import { getMyStudentStatus } from "@/features/students/queries";
import { verificationView } from "@/features/students/status";
import { MeContent } from "@/features/students/app/me-content";
import { ProfileDrawer } from "./profile-drawer";

const NEEDS_ACTION = ["needs_profile", "apply", "resubmit", "rejected", "expired"];

/**
 * The students' top bar on Perqly purple: the "perqly." wordmark opens your profile and
 * settings (the same panel as swiping right on Home), and the bell opens Notifications.
 * Chats is a tab in the bottom bar.
 */
export async function StudentTopBar() {
  const ctx = await getUserContext();
  if (!ctx) return null;
  const supabase = await createClient();
  const [status, unreadRes] = await Promise.all([getMyStudentStatus(), supabase.rpc("unread_notification_count")]);
  const view = verificationView(status);
  const needsAction = view !== null && NEEDS_ACTION.includes(view);
  const unread = typeof unreadRes.data === "number" ? unreadRes.data : 0;

  return (
    <div className="flex h-16 items-center justify-between gap-2 px-4 md:px-5">
      <ProfileDrawer
        triggerLabel={needsAction ? "Your profile and settings, needs attention" : "Your profile and settings"}
        trigger={
          <>
            <span className="font-serif text-[1.875rem] leading-none font-black tracking-[-0.04em] text-white">
              perqly<span className="text-lime-400">.</span>
            </span>
            {needsAction && (
              <span className="absolute -top-0.5 -right-2 size-3 rounded-full bg-orange-500 ring-2 ring-blue-900" aria-hidden />
            )}
          </>
        }
      >
        <MeContent />
      </ProfileDrawer>
      <LiveBell userId={ctx.userId} initialUnread={unread} href="/student/notifications" onDark />
    </div>
  );
}
