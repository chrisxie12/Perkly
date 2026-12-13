"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { BellOff, Search, Store, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { ScreenHeader } from "@/components/student/screen-header";
import { initials } from "@/features/students/app/format";
import { filterInbox, type InboxFilter, type InboxItem } from "../inbox-model";

const ghanaDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Africa/Accra" });
const time = new Intl.DateTimeFormat("en-GH", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Accra" });
const date = new Intl.DateTimeFormat("en-GH", { day: "numeric", month: "short", timeZone: "Africa/Accra" });

function when(iso: string) {
  const d = new Date(iso);
  return ghanaDay(d) === ghanaDay(new Date()) ? time.format(d) : date.format(d);
}

export function InboxList({
  items,
  showFriends,
  initialFilter = "all",
  showShops = true,
  actions,
  children,
}: {
  /** Buttons on the right of the purple header (New chat). */
  actions?: React.ReactNode;
  /** Shown between the header and the list (friend requests). */
  children?: React.ReactNode;
  items: InboxItem[];
  showFriends: boolean;
  /** The Businesses filter, only while Deals are on. */
  showShops?: boolean;
  initialFilter?: InboxFilter;
}) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<InboxFilter>(initialFilter);
  const shown = useMemo(() => filterInbox(items, filter, q), [items, filter, q]);
  const unreadTotal = items.reduce((n, i) => n + (i.unread > 0 && !i.archived ? 1 : 0), 0);
  const archivedTotal = items.filter((i) => i.archived).length;
  const filters: { id: InboxFilter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "unread", label: unreadTotal > 0 ? `Unread (${unreadTotal})` : "Unread" },
    ...(showFriends ? [{ id: "friend" as const, label: "Friends" }] : []),
    ...(showShops ? [{ id: "shop" as const, label: "Businesses" }] : []),
    ...(archivedTotal > 0 || filter === "archived" ? [{ id: "archived" as const, label: `Archived (${archivedTotal})` }] : []),
  ];

  return (
    <div>
      <ScreenHeader title="Chats" actions={actions}>
        <div
          role="search"
          className="flex h-12 items-center gap-2 rounded-full bg-white px-4 focus-within:ring-4 focus-within:ring-lime-400"
        >
          <Search className="size-5 shrink-0 text-ink-600" aria-hidden />
          <label htmlFor="inbox-q" className="sr-only">
            Search chats
          </label>
          <input
            id="inbox-q"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search chats"
            className="min-w-0 flex-1 bg-transparent text-[0.9375rem] text-ink-900 placeholder:text-ink-600 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {q && (
            <button
              type="button"
              onClick={() => setQ("")}
              aria-label="Clear search"
              className="grid size-8 place-items-center rounded-full text-ink-600"
            >
              <X className="size-4" aria-hidden />
            </button>
          )}
        </div>

        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1" role="group" aria-label="Show">
          {filters.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={cn(
                "min-h-9 shrink-0 rounded-full px-4 text-sm font-extrabold transition-colors",
                filter === f.id ? "bg-lime-400 text-ink-900" : "bg-blue-800 text-white",
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      </ScreenHeader>
      {children}

      {shown.length === 0 ? (
        <p className="px-4 py-10 text-center text-[0.9375rem] text-ink-600">
          {q
            ? `No chats match "${q.trim()}".`
            : filter === "unread"
              ? "You're all caught up."
              : filter === "archived"
                ? "No archived chats."
                : "No chats here yet."}
        </p>
      ) : (
        <ul className="mt-3 flex flex-col gap-2">
          {shown.map((c) => (
            <li key={c.key}>
              <Link
                href={c.href}
                className="press flex items-center gap-3 rounded-[1.375rem] bg-white px-3 py-2.5 shadow-[0_2px_10px_rgb(42_15_85/0.08)] hover:bg-white/80"
              >
                <span className="relative shrink-0">
                  {c.photo ? (
                    // eslint-disable-next-line @next/next/no-img-element -- public storage URL
                    <img src={c.photo} alt="" className="size-13 rounded-full bg-blue-100 object-cover ring-3 ring-blue-100" />
                  ) : (
                    <span
                      aria-hidden
                      className={cn(
                        "grid size-13 place-items-center rounded-full font-display text-lg font-bold ring-3 ring-blue-100",
                        c.kind === "friend" ? "bg-blue-200 text-blue-900" : "bg-blue-50 text-blue-700",
                      )}
                    >
                      {initials(c.title)}
                    </span>
                  )}
                  {c.kind === "shop" && (
                    <span
                      aria-hidden
                      className="absolute -right-0.5 -bottom-0.5 grid size-5 place-items-center rounded-full bg-white text-ink-700 ring-2 ring-white"
                    >
                      <Store className="size-3.5" />
                    </span>
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className={cn("truncate text-[0.9375rem] text-ink-900", c.unread > 0 ? "font-extrabold" : "font-bold")}>
                      {c.title}
                      <span className="sr-only">{c.kind === "shop" ? ", business" : ", friend"}</span>
                    </span>
                    <span
                      className={cn("flex shrink-0 items-center gap-1 text-xs", c.unread > 0 ? "font-bold text-blue-500" : "text-ink-600")}
                    >
                      {c.muted && (
                        <>
                          <BellOff className="size-3.5 text-ink-600" aria-hidden />
                          <span className="sr-only">Muted, </span>
                        </>
                      )}
                      {when(c.at)}
                    </span>
                  </span>
                  <span className="mt-0.5 flex items-center justify-between gap-3">
                    <span className={cn("truncate text-sm", c.unread > 0 ? "font-medium text-ink-900" : "text-ink-600")}>
                      {c.fromMe ? "You: " : ""}
                      {c.preview ?? "Say hi"}
                    </span>
                    {c.unread > 0 ? (
                      <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-blue-500 px-1.5 text-xs font-extrabold text-white">
                        {c.unread > 99 ? "99+" : c.unread}
                        <span className="sr-only"> unread</span>
                      </span>
                    ) : (
                      c.closed && <span className="shrink-0 text-xs font-semibold text-ink-600">Closed</span>
                    )}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
