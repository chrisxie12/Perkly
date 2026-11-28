import { z } from "zod";
import { TIMEZONES, isTimezone } from "./time";

// Shapes of what the database functions return (supabase/migrations/20261127*). Parsed with
// .catch fallbacks where a screen can still work without the field.

export const LIFECYCLES = ["draft", "published", "cancelled", "completed", "archived"] as const;
export type Lifecycle = (typeof LIFECYCLES)[number];

export const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  published: "Published",
  registration_open: "Registration open",
  registration_closed: "Registration closed",
  full: "Full",
  cancelled: "Cancelled",
  completed: "Completed",
  archived: "Archived",
};

export const EVENT_TYPES = [
  { value: "event", label: "Event" },
  { value: "conference", label: "Conference" },
  { value: "summit", label: "Summit" },
  { value: "workshop", label: "Workshop" },
  { value: "bootcamp", label: "Bootcamp" },
  { value: "seminar", label: "Seminar" },
  { value: "panel", label: "Panel discussion" },
  { value: "career_fair", label: "Career fair" },
  { value: "networking", label: "Networking" },
  { value: "competition", label: "Competition" },
  { value: "exhibition", label: "Exhibition" },
  { value: "other", label: "Other" },
] as const;
export const typeLabel = (v: string) => EVENT_TYPES.find((t) => t.value === v)?.label ?? "Event";

export const FORMATS = [
  { value: "physical", label: "In person" },
  { value: "online", label: "Online" },
  { value: "hybrid", label: "Hybrid (in person and online)" },
] as const;
export const formatLabel = (v: string) => FORMATS.find((f) => f.value === v)?.label ?? "In person";

export const REGISTRATION_STATUS_LABEL: Record<string, string> = {
  pending: "Waiting for approval",
  confirmed: "Confirmed",
  waitlisted: "Waitlist",
  cancelled: "Cancelled",
  rejected: "Declined",
  attended: "Attended",
  no_show: "No-show",
};

const counts = z.object({
  pending: z.number(),
  confirmed: z.number(),
  waitlisted: z.number(),
  cancelled: z.number(),
  rejected: z.number(),
  attended: z.number(),
  no_show: z.number(),
  registrations: z.number(),
});
export type EventCounts = z.infer<typeof counts>;

export const manageCardSchema = z.object({
  post_id: z.uuid(),
  title: z.string(),
  organisation: z.string(),
  organisation_id: z.uuid(),
  institution: z.string(),
  institution_id: z.uuid(),
  starts_at: z.string(),
  ends_at: z.string().nullable(),
  timezone: z.string(),
  lifecycle: z.string(),
  event_type: z.string(),
  format: z.string(),
  category: z.string().nullable(),
  capacity: z.number().nullable(),
  featured: z.boolean(),
  counts,
  can_see_people: z.boolean(),
  status: z.string(),
  phase: z.string(),
});
export type ManageCard = z.infer<typeof manageCardSchema>;

export const overviewSchema = z.object({
  total: z.number(),
  upcoming: z.number(),
  published: z.number(),
  draft: z.number(),
  completed: z.number(),
  cancelled: z.number(),
  registrations: z.number(),
  confirmed: z.number(),
  attendees: z.number(),
  attendance_rate: z.number().nullable(),
  next_7_days: z.array(
    z.object({
      post_id: z.uuid(),
      title: z.string(),
      starts_at: z.string(),
      status: z.string(),
      taken: z.number(),
      capacity: z.number().nullable(),
    }),
  ),
});
export type EventsOverview = z.infer<typeof overviewSchema>;

export const categorySchema = z.object({ id: z.uuid(), slug: z.string(), name: z.string(), active: z.boolean() });
export type EventCategory = z.infer<typeof categorySchema>;

/** The event as event_json returns it (the parts the management screens use). */
export const eventDataSchema = z.object({
  starts_at: z.string(),
  ends_at: z.string().nullable(),
  venue: z.string().nullable(),
  capacity: z.number().nullable(),
  rsvp_open: z.boolean(),
  going: z.number(),
  ticketed: z.boolean(),
  normal_price: z.number().nullable(),
  student_price: z.number().nullable(),
  lifecycle: z.string(),
  timezone: z.string(),
  event_type: z.string(),
  format: z.string(),
  category: z.object({ slug: z.string(), name: z.string() }).nullable(),
  summary: z.string().nullable(),
  theme: z.string().nullable(),
  featured: z.boolean(),
  venue_address: z.string().nullable(),
  city: z.string().nullable(),
  campus: z.string().nullable(),
  venue_instructions: z.string().nullable(),
  online_platform: z.string().nullable(),
  registration_opens_at: z.string().nullable(),
  registration_closes_at: z.string().nullable(),
  approval_required: z.boolean(),
  waitlist_enabled: z.boolean(),
  cancellation_allowed: z.boolean(),
  audience: z.string(),
  session_registration: z.boolean(),
  spaces_left: z.number().nullable(),
  waitlist_count: z.number(),
  cancelled_at: z.string().nullable(),
  cancel_reason: z.string().nullable(),
  rescheduled_at: z.string().nullable(),
  previous_starts_at: z.string().nullable(),
  contact: z.object({ name: z.string().nullable(), email: z.string().nullable(), phone: z.string().nullable() }).nullable(),
  status: z.string(),
  phase: z.string(),
});
export type EventData = z.infer<typeof eventDataSchema>;

export const eventPageSchema = z.object({
  post: z.object({
    id: z.uuid(),
    title: z.string(),
    body: z.string(),
    link_url: z.string().nullable(),
    status: z.string(),
    organisation: z.object({ id: z.uuid(), name: z.string(), slug: z.string(), kind: z.string() }),
    institution: z.object({ id: z.uuid(), name: z.string(), short_name: z.string() }),
  }),
  event: eventDataSchema,
  questions: z.array(z.object({ id: z.uuid(), prompt: z.string(), kind: z.string(), required: z.boolean() })),
  can_manage: z.boolean(),
  can_scan: z.boolean(),
});
export type EventPage = z.infer<typeof eventPageSchema>;

/** Fields the edit form needs that event_json keeps private (online link etc.), read separately. */
export const eventEditSchema = z.object({
  online_link: z.string().nullable(),
  online_instructions: z.string().nullable(),
  online_link_lead_minutes: z.number(),
  cancel_until_hours: z.number(),
  campus_id: z.uuid().nullable(),
  remind_7d: z.boolean(),
  remind_24h: z.boolean(),
  remind_1h: z.boolean(),
  sessions_no_clash: z.boolean(),
});
export type EventEditExtras = z.infer<typeof eventEditSchema>;

export const attendeeSchema = z.object({
  user_id: z.uuid(),
  name: z.string(),
  institution: z.string().nullable(),
  status: z.string(),
  registered_at: z.string(),
  waitlisted_at: z.string().nullable(),
  decided_at: z.string().nullable(),
  answers: z.record(z.string(), z.unknown()),
  ticket_code: z.string().nullable(),
  checked_in_at: z.string().nullable(),
});
export type Attendee = z.infer<typeof attendeeSchema>;

export const analyticsSchema = counts.extend({
  checked_in: z.number(),
  capacity: z.number().nullable(),
  capacity_used: z.number().nullable(),
  attendance_rate: z.number().nullable(),
  registrations_by_day: z.array(z.object({ day: z.string(), count: z.number() })),
  check_ins_by_hour: z.array(z.object({ hour: z.string(), count: z.number() })),
});
export type EventAnalytics = z.infer<typeof analyticsSchema>;

export const scannableSchema = z.object({
  post_id: z.uuid(),
  title: z.string(),
  starts_at: z.string(),
  ends_at: z.string().nullable(),
  venue: z.string().nullable(),
});
export type ScannableEvent = z.infer<typeof scannableSchema>;

// The event form -------------------------------------------------------------------------------

const optText = (max: number, min = 2) =>
  z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .refine((v) => v === null || (v.length >= min && v.length <= max), { message: `Use ${min} to ${max} characters.` });
const local = z
  .string()
  .trim()
  .refine((v) => v === "" || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v), { message: "Pick a date and time." });
const optInt = (min: number, max: number, message: string) =>
  z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : Number(v)))
    .refine((v) => v === null || (Number.isInteger(v) && v >= min && v <= max), { message });

export const eventFormSchema = z
  .object({
    title: z.string().trim().min(3, "Give the event a title.").max(140, "Keep the title under 140 characters."),
    summary: optText(280),
    description: z.string().trim().min(10, "Describe the event in at least a sentence.").max(5000, "Keep it under 5,000 characters."),
    category: z.string().min(1, "Choose a category."),
    eventType: z.enum(EVENT_TYPES.map((t) => t.value) as [string, ...string[]]),
    format: z.enum(["physical", "online", "hybrid"]),
    timezone: z.string().refine(isTimezone, "Choose a timezone."),
    startsAt: local,
    endsAt: local,
    registrationOpensAt: local,
    registrationClosesAt: local,
    venue: optText(160),
    venueAddress: optText(300),
    campusId: z.string().trim(),
    city: optText(80),
    venueInstructions: optText(1000, 1),
    onlinePlatform: optText(60),
    onlineLink: z
      .string()
      .trim()
      .refine((v) => v === "" || (/^https:\/\/\S+$/.test(v) && v.length <= 500), "Use a full https:// link."),
    onlineInstructions: optText(1000, 1),
    onlineLeadMinutes: optInt(0, 10080, "Use 0 to 10,080 minutes."),
    capacity: optInt(1, 100000, "Use a number from 1 to 100,000, or leave it empty for no limit."),
    approvalRequired: z.boolean(),
    waitlistEnabled: z.boolean(),
    cancellationAllowed: z.boolean(),
    cancelUntilHours: optInt(0, 720, "Use 0 to 720 hours."),
    rsvpOpen: z.boolean(),
    remind7d: z.boolean(),
    remind24h: z.boolean(),
    remind1h: z.boolean(),
    theme: optText(200),
    contactName: optText(120),
    contactEmail: z
      .string()
      .trim()
      .refine((v) => v === "" || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), "Enter a valid email address."),
    contactPhone: z
      .string()
      .trim()
      .refine((v) => v === "" || /^\+?[0-9][0-9 ]{6,19}$/.test(v), "Enter a phone number like +233 20 123 4567."),
    linkUrl: z
      .string()
      .trim()
      .refine((v) => v === "" || /^https:\/\/\S+$/.test(v), "Use a full https:// link."),
    featured: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (v.format !== "online" && !v.venue) ctx.addIssue({ code: "custom", path: ["venue"], message: "Say where it happens." });
    if (v.format !== "physical" && !v.onlineLink) {
      ctx.addIssue({ code: "custom", path: ["onlineLink"], message: "Add the meeting link (only confirmed students will see it)." });
    }
    if (v.startsAt && v.endsAt && v.endsAt <= v.startsAt) {
      ctx.addIssue({ code: "custom", path: ["endsAt"], message: "The end must come after the start." });
    }
    if (v.registrationOpensAt && v.registrationClosesAt && v.registrationClosesAt <= v.registrationOpensAt) {
      ctx.addIssue({ code: "custom", path: ["registrationClosesAt"], message: "Registration must close after it opens." });
    }
  });
export type EventFormValues = z.infer<typeof eventFormSchema>;

export const DEFAULT_TIMEZONE = TIMEZONES[0].value;

// Errors ------------------------------------------------------------------------------------------

const MESSAGES: Record<string, string> = {
  not_found: "That event isn't available to you.",
  event_not_found: "That event isn't available to you.",
  organisation_not_found: "You can't create events for that organisation.",
  event_invalid: "Check the dates and details: the end must come after the start, within a year.",
  category_invalid: "Choose a category from the list.",
  timezone_invalid: "Choose a timezone from the list.",
  use_reschedule: "This event is published, so change its time with Reschedule (students will be told).",
  event_closed: "This event is cancelled, completed or archived, so it can't change.",
  capacity_below_going: "More people already hold places than that. Choose a bigger number.",
  not_draft: "Only drafts can be published or deleted.",
  not_published: "Only published events can do that.",
  registrations_exist: "People have registered, so this can't be undone. Cancel the event instead.",
  starts_in_past: "The start time has passed. Choose a future time.",
  ends_before_start: "The end must come after the start.",
  registration_after_end: "Registration must close before the event ends.",
  registration_window_invalid: "Registration must open before it closes.",
  venue_required: "Add a venue for in-person and hybrid events.",
  online_link_required: "Add the meeting link for online and hybrid events.",
  category_required: "Choose a category before publishing.",
  description_required: "Write a description before publishing.",
  reason_required: "Say why the event is cancelled (students will see it).",
  cannot_complete: "An event can be completed once it has started.",
  cancel_first: "Cancel the event before archiving it, or wait until it's over.",
  not_pending: "That registration has already been decided.",
  event_full: "The event is full. Raise the capacity or turn on the waitlist first.",
  not_eligible: "That student can no longer attend (not verified or not in the audience).",
  note_invalid: "Keep the note between 2 and 300 characters.",
  questions_invalid: "Up to 5 questions, each 3 to 200 characters.",
  helper_not_allowed: "Door helpers must be verified students of the school or members of the organisation.",
  announcement_invalid: "Give the announcement a title (3 to 100 characters) and a message (3 to 500).",
  forbidden: "Only Perqly admins can do that.",
  too_many_requests: "That's a lot of requests in a short time. Wait a little and try again.",
  rate_limited: "That's a lot of requests in a short time. Wait a little and try again.",
  audience_invalid: "Check the audience and try again.",
};

export function eventErrorMessage(raw: string | null | undefined): string {
  if (!raw) return "Something went wrong. Try again.";
  if (MESSAGES[raw]) return MESSAGES[raw];
  const key = Object.keys(MESSAGES).find((k) => raw.includes(k));
  return key ? MESSAGES[key] : "Something went wrong. Try again.";
}

/** "0.333" → "33%". */
export const percent = (v: number | null | undefined) => (v === null || v === undefined ? "–" : `${Math.round(v * 100)}%`);
