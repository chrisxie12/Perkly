import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarDays, Download, Eye, MapPin, Monitor, Pencil, ScanLine } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { getEventDetail, getMembersForManager } from "@/features/campus/queries";
import { TicketPriceForm } from "@/features/campus/components/ticket-price-form";
import { REGISTRATION_STATUS_LABEL, formatLabel, typeLabel, type Attendee } from "../model";
import { getEventAnalytics, getEventAttendees, getEventForEditor, getEventPage } from "../queries";
import { formatInZone } from "../time";
import { AnalyticsPanel, StatusBadge } from "./bits";
import { AnnounceForm, CancelForm, DecideButtons, HelpersForm, LifecycleBar, QuestionsForm, RescheduleForm } from "./manage-actions";

const TABS = [
  ["overview", "Overview"],
  ["registrations", "Registrations"],
  ["attendance", "Attendance"],
  ["analytics", "Analytics"],
  ["settings", "Questions and helpers"],
] as const;
type Tab = (typeof TABS)[number][0];

/**
 * One event's management page, shared by /admin/events/[id] and /organise/[org]/events/[id].
 * What shows depends on what the database lets the caller do (manage, see people, scan).
 */
export async function EventManager({ postId, base, tab: rawTab, saved }: { postId: string; base: string; tab?: string; saved?: boolean }) {
  const page = await getEventPage(postId);
  if (!page || !page.can_manage) notFound();
  const tab: Tab = (TABS.map((t) => t[0]) as string[]).includes(rawTab ?? "") ? (rawTab as Tab) : "overview";
  const ev = page.event;
  const [extras, analytics, attendees] = await Promise.all([
    getEventForEditor(postId),
    tab === "overview" || tab === "analytics" || tab === "settings" ? getEventAnalytics(postId) : Promise.resolve(null),
    tab === "registrations" || tab === "attendance" ? getEventAttendees(postId) : Promise.resolve(null),
  ]);
  const canSeePeople = extras?.helpers !== null && extras?.helpers !== undefined;
  const open = ev.lifecycle === "draft" || ev.lifecycle === "published";
  const href = (t: Tab) => `${base}/${postId}${t === "overview" ? "" : `?tab=${t}`}`;

  return (
    <div className="space-y-6">
      {saved && (
        <p role="status" className="rounded-2xl bg-green-50 p-3 font-semibold text-success">
          Saved.
        </p>
      )}
      <header className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={ev.status} />
          <span className="text-sm text-ink-600">
            {typeLabel(ev.event_type)}
            {ev.category ? ` · ${ev.category.name}` : ""} · {page.post.organisation.name}, {page.post.institution.short_name}
          </span>
        </div>
        <h1 className="text-display-sm font-display font-extrabold">{page.post.title}</h1>
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-ink-700">
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays className="size-4 text-ink-500" aria-hidden /> {formatInZone(ev.starts_at, ev.timezone, true)}
            {ev.ends_at ? ` to ${formatInZone(ev.ends_at, ev.timezone, true)}` : ""}
          </span>
          <span className="inline-flex items-center gap-1.5">
            {ev.format === "online" ? (
              <Monitor className="size-4 text-ink-500" aria-hidden />
            ) : (
              <MapPin className="size-4 text-ink-500" aria-hidden />
            )}
            {ev.format === "online"
              ? `Online${ev.online_platform ? ` (${ev.online_platform})` : ""}`
              : `${ev.venue ?? ""}${ev.format === "hybrid" ? " and online" : ""}`}
          </span>
        </div>
        {ev.lifecycle === "cancelled" && <p className="rounded-2xl bg-red-50 p-3 text-red-800">Cancelled: {ev.cancel_reason}</p>}
        <div className="flex flex-wrap gap-2">
          {open && (
            <Link href={`${base}/${postId}/edit`} className={buttonVariants({ size: "sm" })}>
              <Pencil aria-hidden /> Edit
            </Link>
          )}
          {ev.lifecycle !== "draft" && (
            <Link href={`/student/campus/posts/${postId}`} className={buttonVariants({ size: "sm", variant: "secondary" })}>
              <Eye aria-hidden /> Student view
            </Link>
          )}
          {ev.lifecycle === "published" && (
            <Link href={`${base}/${postId}/door`} className={buttonVariants({ size: "sm", variant: "secondary" })}>
              <ScanLine aria-hidden /> Door check-in
            </Link>
          )}
          {canSeePeople && (
            <a href={`/api/events/${postId}/export`} className={buttonVariants({ size: "sm", variant: "secondary" })} download>
              <Download aria-hidden /> Export CSV
            </a>
          )}
        </div>
        <LifecycleBar page={page} base={base} />
      </header>

      <nav aria-label="Event sections" className="-mx-1 flex [scrollbar-width:none] gap-1 overflow-x-auto px-1 pb-1">
        {TABS.filter(([t]) => canSeePeople || (t !== "registrations" && t !== "attendance")).map(([t, label]) => (
          <Link
            key={t}
            href={href(t)}
            aria-current={t === tab ? "page" : undefined}
            className={cn(
              "shrink-0 rounded-full px-3.5 py-2 text-sm font-semibold",
              t === tab ? "bg-ink-900 text-white" : "bg-white text-ink-700 ring-1 ring-ink-200 hover:bg-ink-50",
            )}
          >
            {label}
          </Link>
        ))}
      </nav>

      {tab === "overview" && (
        <div className="space-y-6">
          {analytics && (
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ["Going", `${analytics.confirmed + analytics.attended}${ev.capacity ? ` of ${ev.capacity}` : ""}`],
                ["Waiting for approval", `${analytics.pending}`],
                ["Waitlist", `${analytics.waitlisted}`],
                ["Checked in", `${analytics.checked_in}`],
              ].map(([k, v]) => (
                <div key={k} className="rounded-2xl bg-white p-3 ring-1 ring-ink-200">
                  <dt className="text-xs font-semibold text-ink-600">{k}</dt>
                  <dd className="mt-0.5 font-display text-xl font-extrabold">{v}</dd>
                </div>
              ))}
            </dl>
          )}
          <Card className="space-y-2">
            <h2 className="font-display text-lg font-bold">Registration</h2>
            <ul className="list-disc space-y-1 pl-5 text-ink-700">
              <li>{formatLabel(ev.format)}.</li>
              <li>{ev.approval_required ? "Each registration needs approval." : "Registrations are confirmed straight away."}</li>
              <li>{ev.waitlist_enabled ? "Waitlist on when full." : "No waitlist."}</li>
              <li>
                {ev.registration_closes_at
                  ? `Closes ${formatInZone(ev.registration_closes_at, ev.timezone, true)}.`
                  : "Open until the event ends."}
                {ev.registration_opens_at ? ` Opens ${formatInZone(ev.registration_opens_at, ev.timezone, true)}.` : ""}
              </li>
              <li>{ev.ticketed ? `Paid at the door: student price GH₵${((ev.student_price ?? 0) / 100).toFixed(2)}.` : "Free."}</li>
            </ul>
          </Card>
          {ev.lifecycle === "published" && (
            <Card className="space-y-3">
              <h2 className="font-display text-lg font-bold">Send an announcement</h2>
              <AnnounceForm base={base} postId={postId} />
            </Card>
          )}
          {open && (
            <Card className="space-y-3">
              <h2 className="font-display text-lg font-bold">Reschedule</h2>
              <RescheduleForm base={base} page={page} />
            </Card>
          )}
          {open && <TicketPrices postId={postId} organisationId={page.post.organisation.id} />}
          {open && (
            <Card className="space-y-3">
              <h2 className="font-display text-lg font-bold">Cancel the event</h2>
              <CancelForm base={base} postId={postId} />
            </Card>
          )}
        </div>
      )}

      {tab === "registrations" && attendees && <Registrations base={base} postId={postId} list={attendees} questions={page.questions} />}

      {tab === "attendance" && attendees && (
        <section className="space-y-3">
          <p className="text-ink-700">
            {attendees.filter((a) => a.checked_in_at).length} checked in of{" "}
            {attendees.filter((a) => ["confirmed", "attended", "no_show"].includes(a.status)).length} confirmed.
          </p>
          <PeopleList list={attendees.filter((a) => ["confirmed", "attended", "no_show"].includes(a.status))} showCheckIn />
        </section>
      )}

      {tab === "analytics" && analytics && <AnalyticsPanel a={analytics} timezone={ev.timezone} />}

      {tab === "settings" && (
        <div className="space-y-6">
          <Card className="space-y-3">
            <h2 className="font-display text-lg font-bold">Registration questions</h2>
            <p className="text-sm text-ink-600">
              Up to 5. Students answer them when registering; you see the answers in Registrations and the export.
            </p>
            <QuestionsForm base={base} page={page} locked={(analytics?.registrations ?? 0) > 0} />
          </Card>
          {canSeePeople && (
            <Helpers base={base} postId={postId} organisationId={page.post.organisation.id} helpers={extras?.helpers ?? []} />
          )}
        </div>
      )}
    </div>
  );
}

async function TicketPrices({ postId, organisationId }: { postId: string; organisationId: string }) {
  const event = await getEventDetail(postId);
  if (!event) return null;
  return (
    <Card>
      <TicketPriceForm postId={postId} organisationId={organisationId} event={event} />
    </Card>
  );
}

async function Helpers({
  base,
  postId,
  organisationId,
  helpers,
}: {
  base: string;
  postId: string;
  organisationId: string;
  helpers: { user_id: string; name: string }[];
}) {
  const members = (await getMembersForManager(organisationId)) ?? [];
  return (
    <Card className="space-y-3">
      <h2 className="font-display text-lg font-bold">Door helpers</h2>
      <HelpersForm
        base={base}
        postId={postId}
        helpers={helpers}
        candidates={members.map((m) => ({ user_id: m.user_id, name: m.name ?? "Member" }))}
      />
    </Card>
  );
}

function Registrations({
  base,
  postId,
  list,
  questions,
}: {
  base: string;
  postId: string;
  list: Attendee[];
  questions: { id: string; prompt: string }[];
}) {
  const pending = list.filter((a) => a.status === "pending");
  const waitlist = list.filter((a) => a.status === "waitlisted");
  const rest = list.filter((a) => a.status !== "pending" && a.status !== "waitlisted");
  return (
    <div className="space-y-6">
      {list.length === 0 && <p className="rounded-2xl bg-ink-50 p-5 text-ink-700">Nobody has registered yet.</p>}
      {pending.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-bold">Waiting for approval ({pending.length})</h2>
          <ul className="space-y-3">
            {pending.map((a) => (
              <li key={a.user_id} className="space-y-2 rounded-2xl bg-white p-4 ring-1 ring-ink-200">
                <p className="font-semibold">
                  {a.name} <span className="font-normal text-ink-600">· {a.institution}</span>
                </p>
                <Answers a={a} questions={questions} />
                <DecideButtons base={base} postId={postId} userId={a.user_id} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {waitlist.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-bold">Waitlist ({waitlist.length})</h2>
          <p className="text-sm text-ink-600">In order. When a place opens, the first person gets it automatically and is told.</p>
          <ol className="list-decimal space-y-1 pl-6">
            {waitlist.map((a) => (
              <li key={a.user_id}>
                {a.name} <span className="text-ink-600">· {a.institution}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
      {rest.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-bold">Everyone else ({rest.length})</h2>
          <PeopleList list={rest} questions={questions} />
        </section>
      )}
    </div>
  );
}

function Answers({ a, questions }: { a: Attendee; questions: { id: string; prompt: string }[] }) {
  const shown = questions.filter((q) => a.answers[q.id] !== undefined);
  if (shown.length === 0) return null;
  return (
    <dl className="space-y-1 text-sm">
      {shown.map((q) => (
        <div key={q.id}>
          <dt className="text-ink-600">{q.prompt}</dt>
          <dd className="font-medium">
            {typeof a.answers[q.id] === "boolean" ? (a.answers[q.id] ? "Yes" : "No") : String(a.answers[q.id])}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function PeopleList({
  list,
  questions = [],
  showCheckIn,
}: {
  list: Attendee[];
  questions?: { id: string; prompt: string }[];
  showCheckIn?: boolean;
}) {
  const time = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "Africa/Accra",
  });
  return (
    <ul className="divide-y divide-ink-200 rounded-2xl bg-white ring-1 ring-ink-200">
      {list.map((a) => (
        <li key={a.user_id} className="px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">
              {a.name} <span className="font-normal text-ink-600">· {a.institution}</span>
            </p>
            <span className="text-sm text-ink-700">
              {showCheckIn && a.checked_in_at
                ? `In at ${time.format(Date.parse(a.checked_in_at))}`
                : (REGISTRATION_STATUS_LABEL[a.status] ?? a.status)}
            </span>
          </div>
          {questions.length > 0 && <Answers a={a} questions={questions} />}
        </li>
      ))}
    </ul>
  );
}
