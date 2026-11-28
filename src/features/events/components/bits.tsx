import Link from "next/link";
import { CalendarDays, MapPin, Monitor, Users } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { STATUS_LABEL, formatLabel, percent, typeLabel, type EventAnalytics, type EventsOverview, type ManageCard } from "../model";
import { formatInZone } from "../time";

const STATUS_TONE: Record<string, string> = {
  draft: "bg-ink-100 text-ink-700",
  published: "bg-blue-50 text-blue-700",
  registration_open: "bg-green-50 text-success",
  registration_closed: "bg-orange-100 text-orange-800",
  full: "bg-orange-100 text-orange-800",
  cancelled: "bg-red-50 text-red-700",
  completed: "bg-ink-100 text-ink-700",
  archived: "bg-ink-100 text-ink-500",
};

/** The status every screen shows, as the database worked it out. */
export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap",
        STATUS_TONE[status] ?? STATUS_TONE.draft,
        className,
      )}
    >
      {STATUS_LABEL[status] ?? status}
    </span>
  );
}

/** The admin overview cards. Real counts only; the attendance rate counts events where the door scanned tickets. */
export function OverviewCards({ o }: { o: EventsOverview }) {
  const cards: [string, string, string][] = [
    ["Upcoming", `${o.upcoming}`, `${o.total} event${o.total === 1 ? "" : "s"} in all`],
    ["Published", `${o.published}`, `${o.draft} draft${o.draft === 1 ? "" : "s"}`],
    ["Completed", `${o.completed}`, `${o.cancelled} cancelled`],
    ["Registrations", `${o.registrations}`, `${o.confirmed} confirmed`],
    ["Attendees", `${o.attendees}`, "checked in at the door"],
    ["Attendance rate", percent(o.attendance_rate), "of confirmed, at events that scanned tickets"],
  ];
  return (
    <section aria-label="Event numbers" className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
      {cards.map(([label, value, note]) => (
        <Card key={label}>
          <p className="text-sm font-semibold text-ink-600">{label}</p>
          <p className="mt-1 font-display text-2xl font-extrabold text-ink-900 sm:text-4xl">{value}</p>
          <p className="mt-1 text-sm text-ink-600">{note}</p>
        </Card>
      ))}
    </section>
  );
}

/** One event in a management list. */
export function ManageRow({ e, href }: { e: ManageCard; href: string }) {
  const place = e.format === "online" ? "Online" : formatLabel(e.format);
  const taken = e.counts.confirmed + e.counts.attended;
  return (
    <Link
      href={href}
      className="block rounded-2xl bg-white p-4 ring-1 ring-ink-200 transition-colors hover:bg-ink-50 focus-visible:ring-2 focus-visible:ring-blue-500"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-ink-900">{e.title}</p>
          <p className="text-sm text-ink-600">
            {e.organisation}, {e.institution}
            {e.category ? ` · ${e.category}` : ""} · {typeLabel(e.event_type)}
          </p>
        </div>
        <StatusBadge status={e.status} />
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-700">
        <span className="inline-flex items-center gap-1.5">
          <CalendarDays className="size-4 text-ink-500" aria-hidden /> {formatInZone(e.starts_at, e.timezone, true)}
        </span>
        <span className="inline-flex items-center gap-1.5">
          {e.format === "online" ? (
            <Monitor className="size-4 text-ink-500" aria-hidden />
          ) : (
            <MapPin className="size-4 text-ink-500" aria-hidden />
          )}{" "}
          {place}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Users className="size-4 text-ink-500" aria-hidden />
          {taken}
          {e.capacity ? ` of ${e.capacity}` : ""} going
          {e.counts.pending > 0 ? `, ${e.counts.pending} waiting for approval` : ""}
          {e.counts.waitlisted > 0 ? `, ${e.counts.waitlisted} on the waitlist` : ""}
        </span>
      </div>
    </Link>
  );
}

/** Small numbered bars: registrations per day, check-ins per hour. Plain SVG from real counts. */
export function BarChart({ title, bars, empty }: { title: string; bars: { label: string; value: number }[]; empty: string }) {
  const max = Math.max(1, ...bars.map((b) => b.value));
  return (
    <figure className="rounded-2xl bg-white p-4 ring-1 ring-ink-200">
      <figcaption className="mb-3 text-sm font-semibold text-ink-700">{title}</figcaption>
      {bars.length === 0 ? (
        <p className="text-sm text-ink-600">{empty}</p>
      ) : (
        <ol className="space-y-1.5">
          {bars.map((b) => (
            <li key={b.label} className="grid grid-cols-[5.5rem_1fr_2.5rem] items-center gap-2 text-sm">
              <span className="truncate text-ink-600">{b.label}</span>
              <span className="h-3 rounded-full bg-ink-100" aria-hidden>
                <span className="block h-3 rounded-full bg-blue-500" style={{ width: `${(b.value / max) * 100}%` }} />
              </span>
              <span className="text-right font-semibold tabular-nums">{b.value}</span>
            </li>
          ))}
        </ol>
      )}
    </figure>
  );
}

export function AnalyticsPanel({ a, timezone }: { a: EventAnalytics; timezone: string }) {
  const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  const hour = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "UTC",
  });
  const stats: [string, string][] = [
    ["Registrations", `${a.registrations}`],
    ["Confirmed", `${a.confirmed + a.attended + a.no_show}`],
    ["Waiting for approval", `${a.pending}`],
    ["Waitlist", `${a.waitlisted}`],
    ["Cancelled", `${a.cancelled}`],
    ["Checked in", `${a.checked_in}`],
    ["No-shows", `${a.no_show}`],
    ["Attendance rate", percent(a.attendance_rate)],
    ["Capacity used", a.capacity ? percent(a.capacity_used) : "No limit"],
  ];
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {stats.map(([k, v]) => (
          <div key={k} className="rounded-2xl bg-white p-3 ring-1 ring-ink-200">
            <dt className="text-xs font-semibold text-ink-600">{k}</dt>
            <dd className="mt-0.5 font-display text-xl font-extrabold">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="grid gap-4 lg:grid-cols-2">
        <BarChart
          title="Registrations by day"
          bars={a.registrations_by_day.map((d) => ({ label: day.format(Date.parse(`${d.day}T00:00:00Z`)), value: d.count }))}
          empty="No registrations yet."
        />
        <BarChart
          title={`Check-ins by hour (${timezone.replace(/_/g, " ")})`}
          bars={a.check_ins_by_hour.map((h) => ({ label: hour.format(Date.parse(`${h.hour}Z`)), value: h.count }))}
          empty="Nobody checked in yet."
        />
      </div>
      <p className="text-xs text-ink-600">The attendance rate shows once the event is over: people checked in out of everyone confirmed.</p>
    </div>
  );
}
