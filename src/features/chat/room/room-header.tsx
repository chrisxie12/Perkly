import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { initials } from "@/features/students/app/format";
import { HeaderStatus } from "./header-status";

/** The solid purple bar at the top of a chat: back, who you're talking to, and actions on the right. */
export function RoomHeader({
  backHref,
  backLabel,
  name,
  sub,
  photo,
  nameHref,
  friend,
  chatId,
  children,
}: {
  backHref: string;
  backLabel: string;
  name: string;
  sub?: string;
  photo?: string | null;
  nameHref?: string;
  friend?: boolean;
  /** When given, the line under the name says "typing…" while the other person types. */
  chatId?: string;
  children?: React.ReactNode;
}) {
  const who = (
    <>
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element -- public storage URL
        <img src={photo} alt="" className="size-10 shrink-0 rounded-full bg-blue-100 object-cover ring-2 ring-blue-800" />
      ) : (
        <span
          aria-hidden
          className={cn(
            "grid size-10 shrink-0 place-items-center rounded-full text-sm font-bold",
            friend ? "bg-blue-200 text-blue-900 ring-2 ring-blue-800" : "bg-white text-blue-700 ring-2 ring-blue-800",
          )}
        >
          {initials(name)}
        </span>
      )}
      <span className="min-w-0">
        <span className="block truncate font-extrabold text-white">{name}</span>
        {chatId ? <HeaderStatus chatId={chatId} sub={sub} /> : sub && <span className="block truncate text-xs text-blue-200">{sub}</span>}
      </span>
    </>
  );
  return (
    <header className="theme-fixed sticky top-[var(--frame-top,4.5rem)] z-10 mb-2 flex items-center gap-1.5 rounded-[1.75rem] bg-blue-900 py-2 pr-1.5 pl-1 text-white shadow-[0_8px_24px_rgb(42_15_85/0.18)]">
      <Link
        href={backHref}
        className="grid size-11 shrink-0 place-items-center rounded-full text-white hover:bg-white/10"
        aria-label={backLabel}
      >
        <ChevronLeft className="size-6" aria-hidden />
      </Link>
      {nameHref ? (
        <Link href={nameHref} className="flex min-w-0 flex-1 items-center gap-2.5">
          {who}
        </Link>
      ) : (
        <span className="flex min-w-0 flex-1 items-center gap-2.5">{who}</span>
      )}
      {children}
    </header>
  );
}
