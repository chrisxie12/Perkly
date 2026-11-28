import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  AlertTriangle,
  CalendarDays,
  CalendarPlus,
  ChevronLeft,
  ExternalLink,
  Info,
  MapPin,
  Monitor,
  Pencil,
  Phone,
  ScanLine,
  Users,
} from "lucide-react";
import { AreaShell } from "@/components/layout/area-shell";
import { getSiteUrl } from "@/lib/env";
import { EmptyState } from "@/components/shared/states";
import { buttonVariants } from "@/components/ui/button";
import { getCampusEnabled } from "@/features/campus/queries";
import { CampusClosed } from "@/features/campus/components/campus-closed";
import { FriendsGoing } from "@/features/friends/components/friends-going";
import { ShareButton } from "@/features/students/app/share-button";
import { getStudentEventPage } from "@/features/events/queries";
import { spacesLabel } from "@/features/events/student";
import { formatLabel, typeLabel } from "@/features/events/model";
import { formatInZone } from "@/features/events/time";
import { googleCalendarUrl } from "@/features/events/calendar";
import { StatusBadge } from "@/features/events/components/bits";
import { EventCountdown } from "@/features/events/components/event-countdown";
import { RegisterPanel } from "@/features/events/components/register-panel";
import { Agenda } from "@/features/events/components/agenda";

export const metadata: Metadata = { title: "Event", robots: { index: false } };

const TIER_LABEL: Record<string, string> = {
  headline: "Headline sponsor",
  gold: "Gold",
  silver: "Silver",
  bronze: "Bronze",
  partner: "Partners",
  media: "Media partners",
};

function Row({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2.5 text-ink-800 [&>svg]:mt-0.5 [&>svg]:size-5 [&>svg]:shrink-0 [&>svg]:text-blue-600">
      {icon}
      <span className="min-w-0">{children}</span>
    </p>
  );
}

export default async function StudentEventPage({ params }: PageProps<"/student/campus/events/[id]">) {
  const enabled = await getCampusEnabled();
  if (!enabled.posts) return <CampusClosed />;
  const { id } = await params;
  const page = /^[0-9a-f-]{36}$/.test(id) ? await getStudentEventPage(id) : null;
  if (!page) {
    return (
      <AreaShell area="student">
        <EmptyState
          title="This event isn't available to you"
          description="It may have been removed, or it's only for verified students of another school."
          action={
            <Link href="/student/campus/events" className={buttonVariants({ variant: "secondary" })}>
              Back to events
            </Link>
          }
        />
      </AreaShell>
    );
  }
  const { post, event: e } = page;
  const path = `/student/campus/events/${post.id}`;
  const place = [e.venue, e.venue_address, e.campus, e.city].filter(Boolean).join(", ");
  const going = e.my_registration?.status === "confirmed" || e.my_registration?.status === "attended";
  const calendar = {
    id: post.id,
    title: post.title,
    startsAt: e.starts_at,
    endsAt: e.ends_at,
    location: e.format === "online" ? "Online" : place || null,
    description: e.summary,
    url: new URL(path, getSiteUrl()).toString(),
    cancelled: e.lifecycle === "cancelled",
  };
  const google = googleCalendarUrl(calendar);
  const keynotes = page.speakers.filter((s) => s.keynote);
  const others = page.speakers.filter((s) => !s.keynote);
  const sponsorTiers = [...new Set(page.sponsors.map((s) => s.tier))];

  return (
    <AreaShell area="student">
      <Link href="/student/campus/events" className="mb-4 inline-flex items-center gap-1 font-semibold text-blue-600">
        <ChevronLeft className="size-5" aria-hidden /> Events
      </Link>
      <div className="grid max-w-5xl gap-6 lg:grid-cols-[1fr_22rem] lg:items-start">
        <div className="min-w-0 lg:col-start-1">
          <header className="rounded-3xl bg-blue-50 p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-blue-800">
              <span>{post.organisation.name}</span>
              <span aria-hidden>·</span>
              <span>{typeLabel(e.event_type)}</span>
              {e.category && (
                <>
                  <span aria-hidden>·</span>
                  <span>{e.category.name}</span>
                </>
              )}
            </div>
            <h1 className="mt-2 font-display text-3xl leading-tight font-extrabold text-ink-900 sm:text-4xl">{post.title}</h1>
            {e.summary && <p className="mt-2 text-lg text-ink-800">{e.summary}</p>}
            {e.theme && <p className="mt-1 text-ink-700">Theme: {e.theme}</p>}
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <StatusBadge status={e.status} />
              <EventCountdown event={{ startsAt: e.starts_at, endsAt: e.ends_at, timezone: e.timezone, lifecycle: e.lifecycle }} />
            </div>
          </header>

          {e.lifecycle === "cancelled" && (
            <p className="mt-4 flex items-start gap-2 rounded-2xl bg-red-50 p-4 text-ink-900" role="status">
              <AlertTriangle className="mt-0.5 size-5 shrink-0 text-red-700" aria-hidden />
              <span>
                <span className="font-semibold">This event is cancelled.</span>
                {e.cancel_reason ? <span className="mt-1 block">{e.cancel_reason}</span> : null}
              </span>
            </p>
          )}
          {e.rescheduled_at && e.previous_starts_at && e.lifecycle !== "cancelled" && (
            <p className="mt-4 flex items-start gap-2 rounded-2xl bg-orange-50 p-4 text-ink-900 ring-1 ring-orange-200">
              <Info className="mt-0.5 size-5 shrink-0 text-orange-700" aria-hidden />
              New time. It was {formatInZone(e.previous_starts_at, e.timezone)}.
            </p>
          )}

          <section aria-label="When and where" className="mt-5 space-y-2.5">
            <Row icon={<CalendarDays aria-hidden />}>
              {formatInZone(e.starts_at, e.timezone, true)}
              {e.ends_at ? ` to ${formatInZone(e.ends_at, e.timezone)}` : ""}
            </Row>
            {e.format !== "online" && (
              <Row icon={<MapPin aria-hidden />}>
                {place || "Venue to be confirmed"}
                {e.venue_instructions && <span className="block text-sm text-ink-600">{e.venue_instructions}</span>}
              </Row>
            )}
            {e.format !== "physical" && (
              <Row icon={<Monitor aria-hidden />}>
                {formatLabel(e.format)}
                {e.online_platform ? ` on ${e.online_platform}` : ""}. The joining link is for registered students.
              </Row>
            )}
            <Row icon={<Users aria-hidden />}>{spacesLabel(e)}</Row>
            <Suspense fallback={null}>
              <FriendsGoing postId={post.id} />
            </Suspense>
          </section>

          <div className="mt-5 flex flex-wrap gap-2">
            <ShareButton title={post.title} path={path} className={buttonVariants({ variant: "secondary", size: "icon" })} />
            {e.lifecycle !== "cancelled" && !e.over && (
              <>
                <a href={`/api/events/${post.id}/calendar`} className={buttonVariants({ variant: "secondary", size: "sm" })} download>
                  <CalendarPlus aria-hidden /> Add to calendar
                </a>
                {google && (
                  <a href={google} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "ghost", size: "sm" })}>
                    Google Calendar
                  </a>
                )}
              </>
            )}
            {page.can_manage && (
              <Link
                href={`/organise/${post.organisation.id}/events/${post.id}`}
                className={buttonVariants({ variant: "ghost", size: "sm" })}
              >
                <Pencil aria-hidden /> Manage
              </Link>
            )}
            {page.can_scan && (
              <Link href={`/student/campus/door/${post.id}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>
                <ScanLine aria-hidden /> Door check-in
              </Link>
            )}
          </div>
        </div>

        <aside className="lg:sticky lg:top-6 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <RegisterPanel page={page} />
        </aside>

        <article className="min-w-0 lg:col-start-1" aria-label="Event details">
          {post.body && (
            <section aria-labelledby="about" className="mt-8">
              <h2 id="about" className="mb-2 font-display text-xl font-bold">
                About
              </h2>
              <p className="text-lg leading-relaxed whitespace-pre-line text-ink-800">{post.body}</p>
              {post.link_url && (
                <a
                  href={post.link_url}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className={`${buttonVariants({ variant: "secondary", size: "sm" })} mt-4`}
                >
                  <ExternalLink aria-hidden /> More information
                </a>
              )}
            </section>
          )}

          {page.sessions.length > 0 && (
            <section aria-labelledby="agenda" className="mt-8">
              <h2 id="agenda" className="mb-3 font-display text-xl font-bold">
                Programme
              </h2>
              <Agenda
                postId={post.id}
                sessions={page.sessions}
                timezone={e.timezone}
                canBook={e.session_registration && going && !e.over}
              />
            </section>
          )}

          {page.speakers.length > 0 && (
            <section aria-labelledby="speakers" className="mt-8">
              <h2 id="speakers" className="mb-3 font-display text-xl font-bold">
                Speakers
              </h2>
              <ul className="grid gap-3 sm:grid-cols-2">
                {[...keynotes, ...others].map((s) => (
                  <li key={s.id} className="rounded-2xl bg-white p-4 ring-1 ring-ink-200">
                    <p className="font-semibold text-ink-900">
                      {s.name}
                      {s.keynote && <span className="ml-2 rounded-full bg-orange-100 px-2 py-0.5 text-xs text-orange-800">Keynote</span>}
                    </p>
                    {(s.title || s.organisation) && (
                      <p className="text-sm text-ink-600">{[s.title, s.organisation].filter(Boolean).join(", ")}</p>
                    )}
                    {s.bio && <p className="mt-2 text-sm whitespace-pre-line text-ink-700">{s.bio}</p>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {page.sponsors.length > 0 && (
            <section aria-labelledby="sponsors" className="mt-8">
              <h2 id="sponsors" className="mb-3 font-display text-xl font-bold">
                Sponsors and partners
              </h2>
              <div className="space-y-4">
                {sponsorTiers.map((tier) => (
                  <div key={tier}>
                    <h3 className="mb-2 text-sm font-semibold text-ink-600">{TIER_LABEL[tier] ?? tier}</h3>
                    <ul className="flex flex-wrap gap-2">
                      {page.sponsors
                        .filter((s) => s.tier === tier)
                        .map((s) => (
                          <li key={s.id}>
                            {s.url ? (
                              <a
                                href={s.url}
                                target="_blank"
                                rel="noopener noreferrer nofollow sponsored"
                                className="inline-flex rounded-full bg-white px-3 py-1.5 font-semibold text-ink-900 ring-1 ring-ink-200 hover:bg-ink-50"
                              >
                                {s.name}
                              </a>
                            ) : (
                              <span className="inline-flex rounded-full bg-white px-3 py-1.5 font-semibold text-ink-900 ring-1 ring-ink-200">
                                {s.name}
                              </span>
                            )}
                          </li>
                        ))}
                    </ul>
                  </div>
                ))}
              </div>
            </section>
          )}

          {e.contact && (
            <section aria-labelledby="contact" className="mt-8">
              <h2 id="contact" className="mb-2 font-display text-xl font-bold">
                Questions about this event
              </h2>
              <Row icon={<Phone aria-hidden />}>{[e.contact.name, e.contact.phone, e.contact.email].filter(Boolean).join(" · ")}</Row>
            </section>
          )}
        </article>
      </div>
    </AreaShell>
  );
}
