"use client";

import { useActionState } from "react";
import { FormMessage } from "@/features/auth/components/form-message";
import { SubmitButton } from "@/features/auth/components/submit-button";
import { idleState } from "@/features/auth/types";
import { bookSession } from "../student-actions";
import type { EventSession } from "../student";

function time(iso: string, tz: string) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(Date.parse(iso));
}

function BookButton({ postId, s }: { postId: string; s: EventSession }) {
  const [state, run] = useActionState(bookSession, idleState);
  const full = !s.mine && s.spaces_left === 0;
  return (
    <form action={run} className="mt-2 space-y-2">
      <input type="hidden" name="postId" value={postId} />
      <input type="hidden" name="sessionId" value={s.id} />
      <input type="hidden" name="book" value={s.mine ? "no" : "yes"} />
      <SubmitButton size="sm" variant={s.mine ? "secondary" : "primary"} disabled={full}>
        {s.mine ? "Cancel booking" : full ? "Full" : "Book this session"}
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

/** The programme, grouped by day. Booking shows only when the event takes session bookings and you're going. */
export function Agenda({
  postId,
  sessions,
  timezone,
  canBook,
}: {
  postId: string;
  sessions: EventSession[];
  timezone: string;
  canBook: boolean;
}) {
  const days = new Map<string, EventSession[]>();
  for (const s of sessions) {
    const day = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, weekday: "long", day: "numeric", month: "long" }).format(
      Date.parse(s.starts_at),
    );
    days.set(day, [...(days.get(day) ?? []), s]);
  }
  return (
    <div className="space-y-6">
      {[...days.entries()].map(([day, list]) => (
        <div key={day}>
          {days.size > 1 && <h3 className="mb-2 font-semibold text-ink-700">{day}</h3>}
          <ol className="space-y-3">
            {list.map((s) => (
              <li key={s.id} className="grid grid-cols-[4.5rem_1fr] gap-3 rounded-2xl bg-white p-4 ring-1 ring-ink-200">
                <p className="text-sm font-semibold text-blue-700 tabular-nums">
                  {time(s.starts_at, timezone)}
                  <span className="block font-normal text-ink-600">{time(s.ends_at, timezone)}</span>
                </p>
                <div className="min-w-0">
                  <p className="font-semibold text-ink-900">{s.title}</p>
                  {(s.room || s.speakers.length > 0) && (
                    <p className="text-sm text-ink-600">
                      {[s.room, s.speakers.map((sp) => sp.name).join(", ")].filter(Boolean).join(" · ")}
                    </p>
                  )}
                  {s.description && <p className="mt-1 text-sm whitespace-pre-line text-ink-700">{s.description}</p>}
                  {s.capacity !== null && (
                    <p className="mt-1 text-xs text-ink-600">
                      {s.spaces_left === 0 ? "Full" : `${s.spaces_left} of ${s.capacity} places left`}
                    </p>
                  )}
                  {canBook && <BookButton postId={postId} s={s} />}
                </div>
              </li>
            ))}
          </ol>
        </div>
      ))}
      <p className="text-sm text-ink-600">Times are {timezone === "Africa/Accra" ? "Ghana time" : timezone.replace(/_/g, " ")}.</p>
    </div>
  );
}
