import { z } from "zod";
import { eventDataSchema } from "./model";

// What students see of an event. Everything comes from the database already filtered to what
// the caller may see: the online link only reaches confirmed attendees shortly before the start,
// and only the caller's own registration and ticket are included.

const ticketSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  status: z.enum(["active", "checked_in", "cancelled"]),
  normal_price: z.number(),
  student_price: z.number(),
  created_at: z.string(),
  checked_in_at: z.string().nullable(),
  qr: z.string().optional(),
});

export const REGISTRATION_STATES = ["pending", "confirmed", "waitlisted", "attended", "cancelled", "rejected", "no_show"] as const;
export type RegistrationState = (typeof REGISTRATION_STATES)[number];

export const studentEventSchema = eventDataSchema.extend({
  i_am_going: z.boolean(),
  over: z.boolean(),
  poster_path: z.string().nullable().default(null),
  online_link: z.string().nullable().default(null),
  online_link_from: z.string().nullable().default(null),
  online_instructions: z.string().nullable().default(null),
  cancel_until: z.string().nullable().default(null),
  registration_open: z.boolean().default(false),
  my_ticket: ticketSchema.nullable().default(null),
  my_registration: z
    .object({
      status: z.enum(REGISTRATION_STATES),
      created_at: z.string(),
      decision_note: z.string().nullable(),
      waitlist_position: z.number().nullable(),
    })
    .nullable()
    .default(null),
});
export type StudentEvent = z.infer<typeof studentEventSchema>;

export const eventCardSchema = z.object({
  post_id: z.uuid(),
  title: z.string(),
  organisation: z.string(),
  institution: z.string().optional(),
  event: studentEventSchema,
});
export type EventCard = z.infer<typeof eventCardSchema>;

const sessionSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  description: z.string().nullable(),
  kind: z.string(),
  starts_at: z.string(),
  ends_at: z.string(),
  room: z.string().nullable(),
  capacity: z.number().nullable(),
  spaces_left: z.number().nullable(),
  mine: z.boolean(),
  speakers: z.array(z.object({ id: z.uuid(), name: z.string(), role: z.string().nullable() })),
});
export type EventSession = z.infer<typeof sessionSchema>;

export const studentEventPageSchema = z.object({
  post: z.object({
    id: z.uuid(),
    title: z.string(),
    body: z.string(),
    link_url: z.string().nullable(),
    status: z.string(),
    organisation: z.object({
      id: z.uuid(),
      name: z.string(),
      slug: z.string(),
      kind: z.string(),
      logo_path: z.string().nullable().default(null),
    }),
    institution: z.object({ id: z.uuid(), name: z.string(), short_name: z.string() }),
  }),
  event: studentEventSchema,
  questions: z.array(z.object({ id: z.uuid(), prompt: z.string(), kind: z.string(), required: z.boolean() })),
  sessions: z.array(sessionSchema).default([]),
  speakers: z
    .array(
      z.object({
        id: z.uuid(),
        name: z.string(),
        title: z.string().nullable(),
        organisation: z.string().nullable(),
        bio: z.string().nullable(),
        keynote: z.boolean(),
      }),
    )
    .default([]),
  sponsors: z.array(z.object({ id: z.uuid(), name: z.string(), tier: z.string(), url: z.string().nullable() })).default([]),
  can_manage: z.boolean(),
  can_scan: z.boolean(),
});
export type StudentEventPage = z.infer<typeof studentEventPageSchema>;

export const MY_EVENT_TABS = [
  { value: "upcoming", label: "Going", empty: "Events you register for show up here, with your ticket." },
  { value: "pending", label: "Waiting for approval", empty: "Nothing waiting. Some events need the organisers to approve you first." },
  { value: "waitlisted", label: "Waitlist", empty: "You're not on any waitlists." },
  { value: "attended", label: "Attended", empty: "Events you check in at show up here." },
  { value: "cancelled", label: "Cancelled", empty: "Nothing cancelled." },
] as const;
export type MyEventTab = (typeof MY_EVENT_TABS)[number]["value"];
export const isMyEventTab = (v: unknown): v is MyEventTab => MY_EVENT_TABS.some((t) => t.value === v);

export type DiscoverFilters = {
  q?: string;
  category?: string;
  format?: string;
  price?: "free" | "paid";
  when?: "today" | "weekend" | "week" | "month";
};

/** The searchParams of the discovery page, cleaned. Unknown values are dropped. */
export function readDiscoverFilters(sp: Record<string, string | string[] | undefined>): DiscoverFilters {
  const one = (k: string) => {
    const v = sp[k];
    const s = (Array.isArray(v) ? v[0] : v)?.trim();
    return s ? s : undefined;
  };
  const q = one("q")?.slice(0, 60);
  const category = one("category");
  const format = one("format");
  const price = one("price");
  const when = one("when");
  return {
    ...(q ? { q } : {}),
    ...(category && /^[a-z0-9-]{2,40}$/.test(category) ? { category } : {}),
    ...(format && ["physical", "online", "hybrid"].includes(format) ? { format } : {}),
    ...(price === "free" || price === "paid" ? { price } : {}),
    ...(when === "today" || when === "weekend" || when === "week" || when === "month" ? { when } : {}),
  };
}

/** What a student can do about an event right now, from the database's own status fields. */
export type RegisterView =
  | { kind: "ticket" }
  | { kind: "pending" }
  | { kind: "waitlisted"; position: number | null }
  | { kind: "attended" }
  | { kind: "rejected"; note: string | null }
  | { kind: "register"; label: string; note: string | null }
  | { kind: "closed"; reason: string };

export function registerView(e: StudentEvent): RegisterView {
  const r = e.my_registration?.status;
  if (r === "attended" || e.my_ticket?.status === "checked_in") return { kind: "attended" };
  if (r === "confirmed") return { kind: "ticket" };
  if (r === "pending") return { kind: "pending" };
  if (r === "waitlisted") return { kind: "waitlisted", position: e.my_registration?.waitlist_position ?? null };
  if (r === "rejected") return { kind: "rejected", note: e.my_registration?.decision_note ?? null };
  if (e.lifecycle === "cancelled") return { kind: "closed", reason: "This event is cancelled." };
  if (e.over || e.phase === "ended") return { kind: "closed", reason: "This event has finished." };
  if (e.status === "published") return { kind: "closed", reason: "Registration hasn't opened yet." };
  if (!e.registration_open) return { kind: "closed", reason: "Registration is closed." };
  const full = e.spaces_left !== null && e.spaces_left <= 0;
  if (full && !e.waitlist_enabled && !e.approval_required) return { kind: "closed", reason: "This event is full." };
  if (e.approval_required) {
    return { kind: "register", label: "Ask to attend", note: "The organisers approve each registration. We'll tell you their answer." };
  }
  if (full)
    return {
      kind: "register",
      label: "Join the waitlist",
      note: "It's full. If a place opens up, the first person on the waitlist gets it.",
    };
  return { kind: "register", label: e.ticketed ? "Get ticket" : "Register", note: null };
}

/** Whether the student may cancel their own place now (the database checks again). */
export function canCancel(e: StudentEvent, now: number): boolean {
  const r = e.my_registration?.status;
  if (!r || !["pending", "confirmed", "waitlisted"].includes(r)) return false;
  if (e.over || e.lifecycle !== "published") return false;
  if (r !== "confirmed") return true;
  if (!e.cancellation_allowed) return false;
  return !e.cancel_until || now < Date.parse(e.cancel_until);
}

export function spacesLabel(e: StudentEvent): string {
  if (e.capacity === null) return `${e.going} going`;
  if (e.spaces_left === 0) return e.waitlist_enabled && e.waitlist_count > 0 ? `Full · ${e.waitlist_count} on the waitlist` : "Full";
  return `${e.going} going · ${e.spaces_left} place${e.spaces_left === 1 ? "" : "s"} left`;
}

const STUDENT_MESSAGES: Record<string, string> = {
  not_found: "This event isn't available to you.",
  event_not_found: "This event isn't available to you.",
  registration_rejected: "The organisers declined your registration for this event.",
  event_cancelled: "This event is cancelled.",
  event_over: "This event has finished.",
  rsvp_closed: "Registration is closed.",
  registration_not_open: "Registration hasn't opened yet.",
  registration_closed: "Registration is closed.",
  event_full: "The event is full.",
  answers_invalid: "Check your answers and try again.",
  answer_required: "Answer the required questions.",
  cancel_not_allowed: "The organisers don't allow cancelling for this event. Contact them if you can't go.",
  cancel_too_late: "It's too close to the start to cancel. Contact the organisers if you can't go.",
  already_checked_in: "You've already checked in, so this can't be cancelled.",
  sessions_not_bookable: "Sessions at this event don't need booking.",
  register_for_event_first: "Register for the event first, then book sessions.",
  session_over: "That session has finished.",
  session_full: "That session is full.",
  session_clash: "You've booked another session at the same time. Cancel that one first.",
  campus_disabled: "Campus isn't open yet.",
  account_suspended: "Your account is suspended, so you can't register for events.",
  not_verified: "Verify your student status first.",
  too_many_requests: "That's a lot of requests in a short time. Wait a little and try again.",
  rate_limited: "That's a lot of requests in a short time. Wait a little and try again.",
};

export function studentEventMessage(raw: string | null | undefined): string {
  if (!raw) return "Something went wrong. Try again.";
  if (STUDENT_MESSAGES[raw]) return STUDENT_MESSAGES[raw];
  const key = Object.keys(STUDENT_MESSAGES)
    .sort((a, b) => b.length - a.length)
    .find((k) => raw.includes(k));
  return key ? STUDENT_MESSAGES[key] : "Something went wrong. Try again.";
}

/** Answers come in as answer:<question id> fields: text, or "yes"/"no" for yes-or-no questions. */
export function readAnswers(formData: FormData): Record<string, string | boolean> | null {
  const out: Record<string, string | boolean> = {};
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith("answer:") || typeof value !== "string") continue;
    const id = key.slice(7);
    if (!z.uuid().safeParse(id).success) return null;
    const kind = formData.get(`kind:${id}`);
    const v = value.trim();
    if (v === "") continue;
    if (kind === "yes_no") {
      if (v !== "yes" && v !== "no") return null;
      out[id] = v === "yes";
    } else {
      out[id] = v.slice(0, 500);
    }
  }
  return out;
}
