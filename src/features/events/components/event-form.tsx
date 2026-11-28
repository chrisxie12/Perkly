"use client";

import { useActionState, useState } from "react";
import { FieldError, FieldHint, Input, Label, NativeSelect, Textarea } from "@/components/ui/input";
import { FormMessage } from "@/features/auth/components/form-message";
import { SubmitButton } from "@/features/auth/components/submit-button";
import { idleState } from "@/features/auth/types";
import { saveEvent } from "../actions";
import { EVENT_TYPES, FORMATS, type EventCategory, type EventPage } from "../model";
import type { EventEditorData } from "../queries";
import { TIMEZONES, utcToZonedInput } from "../time";

/**
 * Create or edit an event, in sections. Saving keeps a draft a draft; publishing is a separate
 * step. A published event's time is changed with Reschedule, so those fields are locked here.
 */
export function EventForm({
  base,
  organisationId,
  page,
  extras,
  categories,
  campuses,
  canFeature,
}: {
  base: string;
  organisationId?: string;
  page?: EventPage;
  extras?: EventEditorData | null;
  categories: EventCategory[];
  campuses: { id: string; name: string }[];
  canFeature: boolean;
}) {
  const [state, action] = useActionState(saveEvent, idleState);
  const e = state.fieldErrors ?? {};
  const ev = page?.event;
  const locked = Boolean(ev && ev.lifecycle !== "draft");
  const [format, setFormat] = useState(ev?.format ?? "physical");
  const [timezone, setTimezone] = useState(ev?.timezone ?? "Africa/Accra");
  const tzKnown = TIMEZONES.some((t) => t.value === timezone);
  const local = (iso: string | null | undefined) => utcToZonedInput(iso, timezone);

  const field = (name: string, label: string, input: React.ReactNode, hint?: string) => (
    <div>
      <Label htmlFor={name}>{label}</Label>
      {input}
      {hint && !e[name] && <FieldHint>{hint}</FieldHint>}
      {e[name] && <FieldError id={`${name}-error`}>{e[name]}</FieldError>}
    </div>
  );
  const check = (name: string, label: string, defaultChecked: boolean, hint?: string) => (
    <label className="flex items-start gap-3 rounded-xl p-2 hover:bg-ink-50">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="mt-1 size-4 accent-blue-600" />
      <span>
        <span className="font-medium text-ink-900">{label}</span>
        {hint && <span className="block text-sm text-ink-600">{hint}</span>}
      </span>
    </label>
  );
  const section = (title: string, children: React.ReactNode, note?: string) => (
    <fieldset className="space-y-4 rounded-2xl bg-white p-4 ring-1 ring-ink-200 sm:p-6">
      <legend className="sr-only">{title}</legend>
      <div>
        <h2 className="font-display text-lg font-bold">{title}</h2>
        {note && <p className="text-sm text-ink-600">{note}</p>}
      </div>
      {children}
    </fieldset>
  );

  return (
    <form action={action} noValidate className="max-w-3xl space-y-5">
      <input type="hidden" name="base" value={base} />
      {page && <input type="hidden" name="postId" value={page.post.id} />}
      {organisationId && <input type="hidden" name="organisationId" value={organisationId} />}
      {locked && <input type="hidden" name="published" value="1" />}

      {section(
        "Basics",
        <>
          {field(
            "title",
            "Title",
            <Input id="title" name="title" defaultValue={page?.post.title} invalid={Boolean(e.title)} maxLength={140} />,
          )}
          {field(
            "summary",
            "Short summary",
            <Input id="summary" name="summary" defaultValue={ev?.summary ?? ""} invalid={Boolean(e.summary)} maxLength={280} />,
            "One line for event cards. Optional.",
          )}
          {field(
            "description",
            "Description",
            <Textarea id="description" name="description" rows={6} defaultValue={page?.post.body} invalid={Boolean(e.description)} />,
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            {field(
              "category",
              "Category",
              <NativeSelect id="category" name="category" defaultValue={ev?.category?.slug ?? ""} invalid={Boolean(e.category)}>
                <option value="" disabled>
                  Choose…
                </option>
                {categories
                  .filter((c) => c.active || c.slug === ev?.category?.slug)
                  .map((c) => (
                    <option key={c.slug} value={c.slug}>
                      {c.name}
                    </option>
                  ))}
              </NativeSelect>,
            )}
            {field(
              "eventType",
              "Type",
              <NativeSelect id="eventType" name="eventType" defaultValue={ev?.event_type ?? "event"}>
                {EVENT_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </NativeSelect>,
            )}
          </div>
          {field(
            "theme",
            "Theme",
            <Input id="theme" name="theme" defaultValue={ev?.theme ?? ""} invalid={Boolean(e.theme)} maxLength={200} />,
            "For conferences and summits. Optional.",
          )}
          {field(
            "linkUrl",
            "Website or external link",
            <Input
              id="linkUrl"
              name="linkUrl"
              type="url"
              inputMode="url"
              defaultValue={page?.post.link_url ?? ""}
              invalid={Boolean(e.linkUrl)}
            />,
            "Optional. https:// only.",
          )}
          {canFeature &&
            check(
              "featured",
              "Feature this event",
              ev?.featured ?? false,
              "Shown in the Featured row at the top of the student events page. Perqly admins only.",
            )}
        </>,
      )}

      {section(
        "Date and time",
        <>
          {field(
            "timezone",
            "Timezone",
            <NativeSelect id="timezone" name="timezone" value={timezone} onChange={(x) => setTimezone(x.target.value)} disabled={locked}>
              {!tzKnown && <option value={timezone}>{timezone}</option>}
              {TIMEZONES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </NativeSelect>,
            "The times below are in this timezone. Students see the right time wherever they are.",
          )}
          {locked && <input type="hidden" name="timezone" value={timezone} />}
          <div className="grid gap-4 sm:grid-cols-2">
            {field(
              "startsAt",
              "Starts",
              <Input
                id="startsAt"
                name="startsAt"
                type="datetime-local"
                defaultValue={local(ev?.starts_at)}
                invalid={Boolean(e.startsAt)}
                disabled={locked}
              />,
            )}
            {field(
              "endsAt",
              "Ends",
              <Input
                id="endsAt"
                name="endsAt"
                type="datetime-local"
                defaultValue={local(ev?.ends_at)}
                invalid={Boolean(e.endsAt)}
                disabled={locked}
              />,
              "Optional. Multi-day and multi-week events are fine.",
            )}
          </div>
          {locked && (
            <p className="rounded-xl bg-blue-50 p-3 text-sm text-ink-900">
              This event is published. To change its time, use Reschedule on the event page: everyone registered is told.
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            {field(
              "registrationOpensAt",
              "Registration opens",
              <Input
                id="registrationOpensAt"
                name="registrationOpensAt"
                type="datetime-local"
                defaultValue={local(ev?.registration_opens_at)}
                invalid={Boolean(e.registrationOpensAt)}
              />,
              "Optional. Empty: as soon as it's published.",
            )}
            {field(
              "registrationClosesAt",
              "Registration closes",
              <Input
                id="registrationClosesAt"
                name="registrationClosesAt"
                type="datetime-local"
                defaultValue={local(ev?.registration_closes_at)}
                invalid={Boolean(e.registrationClosesAt)}
              />,
              "Optional. Empty: when the event ends.",
            )}
          </div>
        </>,
      )}

      {section(
        "Place",
        <>
          <div role="radiogroup" aria-label="Format" className="flex flex-wrap gap-2">
            {FORMATS.map((f) => (
              <label
                key={f.value}
                className={`cursor-pointer rounded-full px-4 py-2 text-sm font-semibold ring-1 ${format === f.value ? "bg-ink-900 text-white ring-ink-900" : "bg-white text-ink-700 ring-ink-200"}`}
              >
                <input
                  type="radio"
                  name="format"
                  value={f.value}
                  checked={format === f.value}
                  onChange={() => setFormat(f.value)}
                  className="sr-only"
                />
                {f.label}
              </label>
            ))}
          </div>
          {format !== "online" && (
            <div className="grid gap-4 sm:grid-cols-2">
              {field(
                "venue",
                "Venue",
                <Input id="venue" name="venue" defaultValue={ev?.venue ?? ""} invalid={Boolean(e.venue)} maxLength={160} />,
                "For example: Main auditorium",
              )}
              {field(
                "venueAddress",
                "Address",
                <Input id="venueAddress" name="venueAddress" defaultValue={ev?.venue_address ?? ""} invalid={Boolean(e.venueAddress)} />,
                "Optional",
              )}
              {campuses.length > 0 &&
                field(
                  "campusId",
                  "Campus",
                  <NativeSelect id="campusId" name="campusId" defaultValue={extras?.campus_id ?? ""}>
                    <option value="">Not set</option>
                    {campuses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </NativeSelect>,
                )}
              {field("city", "City", <Input id="city" name="city" defaultValue={ev?.city ?? ""} invalid={Boolean(e.city)} />, "Optional")}
              <div className="sm:col-span-2">
                {field(
                  "venueInstructions",
                  "Directions",
                  <Textarea
                    id="venueInstructions"
                    name="venueInstructions"
                    rows={2}
                    defaultValue={ev?.venue_instructions ?? ""}
                    invalid={Boolean(e.venueInstructions)}
                  />,
                  "Optional. Which gate, which floor.",
                )}
              </div>
            </div>
          )}
          {format !== "physical" && (
            <div className="grid gap-4 sm:grid-cols-2">
              {field(
                "onlinePlatform",
                "Platform",
                <Input
                  id="onlinePlatform"
                  name="onlinePlatform"
                  defaultValue={ev?.online_platform ?? ""}
                  placeholder="Google Meet, Zoom…"
                />,
              )}
              {field(
                "onlineLink",
                "Meeting link",
                <Input
                  id="onlineLink"
                  name="onlineLink"
                  type="url"
                  inputMode="url"
                  defaultValue={extras?.online_link ?? ""}
                  invalid={Boolean(e.onlineLink)}
                />,
                "Private: only confirmed students see it, shortly before the start.",
              )}
              {field(
                "onlineLeadMinutes",
                "Show the link this many minutes before",
                <Input
                  id="onlineLeadMinutes"
                  name="onlineLeadMinutes"
                  inputMode="numeric"
                  defaultValue={extras?.online_link_lead_minutes ?? 60}
                  invalid={Boolean(e.onlineLeadMinutes)}
                />,
              )}
              <div className="sm:col-span-2">
                {field(
                  "onlineInstructions",
                  "Joining instructions",
                  <Textarea id="onlineInstructions" name="onlineInstructions" rows={2} defaultValue={extras?.online_instructions ?? ""} />,
                  "Optional. Only confirmed students see these.",
                )}
              </div>
            </div>
          )}
        </>,
      )}

      {section(
        "Registration",
        <>
          {field(
            "capacity",
            "Places",
            <Input id="capacity" name="capacity" inputMode="numeric" defaultValue={ev?.capacity ?? ""} invalid={Boolean(e.capacity)} />,
            "Empty: no limit.",
          )}
          <div className="grid gap-1 sm:grid-cols-2">
            {check("rsvpOpen", "Registration open", ev?.rsvp_open ?? true, "Turn off to pause registrations.")}
            {check(
              "approvalRequired",
              "Approve each registration",
              ev?.approval_required ?? false,
              "Students wait until an organiser approves.",
            )}
            {check("waitlistEnabled", "Waitlist when full", ev?.waitlist_enabled ?? false, "First come, first served when a place opens.")}
            {check("cancellationAllowed", "Students can cancel", ev?.cancellation_allowed ?? true)}
          </div>
          {field(
            "cancelUntilHours",
            "Stop cancellations this many hours before",
            <Input
              id="cancelUntilHours"
              name="cancelUntilHours"
              inputMode="numeric"
              defaultValue={extras?.cancel_until_hours ?? 0}
              invalid={Boolean(e.cancelUntilHours)}
            />,
            "0: until the start.",
          )}
          <p className="text-sm font-semibold text-ink-700">Reminders to registered students</p>
          <div className="grid gap-1 sm:grid-cols-3">
            {check("remind7d", "7 days before", extras?.remind_7d ?? true)}
            {check("remind24h", "24 hours before", extras?.remind_24h ?? true)}
            {check("remind1h", "1 hour before", extras?.remind_1h ?? true)}
          </div>
          <p className="text-sm text-ink-600">
            This pilot has no online payment. For a paid event, set the normal and student prices on the event&apos;s page after saving:
            students pay at the door.
          </p>
        </>,
      )}

      {section(
        "Organiser contact",
        <div className="grid gap-4 sm:grid-cols-3">
          {field(
            "contactName",
            "Name",
            <Input id="contactName" name="contactName" defaultValue={ev?.contact?.name ?? ""} invalid={Boolean(e.contactName)} />,
          )}
          {field(
            "contactEmail",
            "Email",
            <Input
              id="contactEmail"
              name="contactEmail"
              type="email"
              defaultValue={ev?.contact?.email ?? ""}
              invalid={Boolean(e.contactEmail)}
            />,
          )}
          {field(
            "contactPhone",
            "Phone",
            <Input
              id="contactPhone"
              name="contactPhone"
              type="tel"
              defaultValue={ev?.contact?.phone ?? ""}
              invalid={Boolean(e.contactPhone)}
            />,
          )}
        </div>,
        "Optional. Shown on the event page so students can ask questions.",
      )}

      <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] z-10 flex items-center gap-3 rounded-2xl bg-white/95 p-3 ring-1 ring-ink-200 backdrop-blur lg:bottom-4">
        <SubmitButton>{page ? "Save changes" : "Save draft"}</SubmitButton>
        <p className="text-sm text-ink-600">
          {page && !locked
            ? "Still a draft until you publish it."
            : !page
              ? "You can publish it from the next page."
              : "Changes show to students straight away."}
        </p>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
