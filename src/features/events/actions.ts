"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { hasSupabaseEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { fieldErrors } from "@/features/auth/schemas";
import type { FormState } from "@/features/auth/types";
import { eventErrorMessage, eventFormSchema } from "./model";
import { zonedToUtc } from "./time";

// Every action calls a database function that checks who the caller is (organiser role, Perqly
// admin with two-factor), validates, and writes the audit log. Nothing here is trusted on its own.

const unavailable: FormState = { status: "error", message: "This isn't available in this environment yet." };
const uuid = z.uuid();
const str = (v: FormDataEntryValue | null) => (typeof v === "string" ? v : "");
const on = (fd: FormData, k: string) => fd.get(k) === "on";

/** Where the manage screens live for this caller: /admin/events or /organise/<org>/events. */
function basePath(fd: FormData): string {
  const base = str(fd.get("base"));
  return /^\/admin\/events$|^\/organise\/[0-9a-f-]{36}\/events$/.test(base) ? base : "/admin/events";
}

function revalidateEvents(base: string, postId?: string) {
  revalidatePath(base, "layout");
  if (postId) revalidatePath(`/student/campus/posts/${postId}`);
  revalidatePath("/student/campus/events");
}

async function rpc(fn: string, args: Record<string, unknown>) {
  const supabase = await createClient();
  return supabase.rpc(fn, args);
}

// Create and edit ---------------------------------------------------------------------------------

export async function saveEvent(_prev: FormState, formData: FormData): Promise<FormState> {
  const postId = str(formData.get("postId")) || null;
  const organisationId = str(formData.get("organisationId")) || null;
  const published = formData.get("published") === "1";
  const parsed = eventFormSchema.safeParse({
    title: str(formData.get("title")),
    summary: str(formData.get("summary")),
    description: str(formData.get("description")),
    category: str(formData.get("category")),
    eventType: str(formData.get("eventType")) || "event",
    format: str(formData.get("format")) || "physical",
    timezone: str(formData.get("timezone")) || "Africa/Accra",
    startsAt: str(formData.get("startsAt")),
    endsAt: str(formData.get("endsAt")),
    registrationOpensAt: str(formData.get("registrationOpensAt")),
    registrationClosesAt: str(formData.get("registrationClosesAt")),
    venue: str(formData.get("venue")),
    venueAddress: str(formData.get("venueAddress")),
    campusId: str(formData.get("campusId")),
    city: str(formData.get("city")),
    venueInstructions: str(formData.get("venueInstructions")),
    onlinePlatform: str(formData.get("onlinePlatform")),
    onlineLink: str(formData.get("onlineLink")),
    onlineInstructions: str(formData.get("onlineInstructions")),
    onlineLeadMinutes: str(formData.get("onlineLeadMinutes")),
    capacity: str(formData.get("capacity")),
    approvalRequired: on(formData, "approvalRequired"),
    waitlistEnabled: on(formData, "waitlistEnabled"),
    cancellationAllowed: on(formData, "cancellationAllowed"),
    cancelUntilHours: str(formData.get("cancelUntilHours")),
    rsvpOpen: on(formData, "rsvpOpen"),
    remind7d: on(formData, "remind7d"),
    remind24h: on(formData, "remind24h"),
    remind1h: on(formData, "remind1h"),
    theme: str(formData.get("theme")),
    contactName: str(formData.get("contactName")),
    contactEmail: str(formData.get("contactEmail")),
    contactPhone: str(formData.get("contactPhone")),
    linkUrl: str(formData.get("linkUrl")),
    featured: on(formData, "featured"),
  });
  if (!parsed.success) return { status: "error", message: "Check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  const v = parsed.data;
  if (postId && !uuid.safeParse(postId).success) return { status: "error", message: "Reload the page and try again." };
  if (!postId && !uuid.safeParse(organisationId).success) return { status: "error", message: "Choose who is organising the event." };
  if (!published && !v.startsAt) return { status: "error", fieldErrors: { startsAt: "Pick when it starts." } };
  if (!hasSupabaseEnv()) return unavailable;

  const data: Record<string, unknown> = {
    title: v.title,
    description: v.description,
    summary: v.summary,
    category: v.category,
    event_type: v.eventType,
    format: v.format,
    timezone: v.timezone,
    registration_opens_at: zonedToUtc(v.registrationOpensAt, v.timezone),
    registration_closes_at: zonedToUtc(v.registrationClosesAt, v.timezone),
    venue: v.format === "online" ? null : v.venue,
    venue_address: v.format === "online" ? null : v.venueAddress,
    campus_id: v.format === "online" || !v.campusId ? null : v.campusId,
    city: v.format === "online" ? null : v.city,
    venue_instructions: v.format === "online" ? null : v.venueInstructions,
    online_platform: v.format === "physical" ? null : v.onlinePlatform,
    online_link: v.format === "physical" ? null : v.onlineLink || null,
    online_instructions: v.format === "physical" ? null : v.onlineInstructions,
    online_link_lead_minutes: v.onlineLeadMinutes ?? 60,
    capacity: v.capacity,
    approval_required: v.approvalRequired,
    waitlist_enabled: v.waitlistEnabled,
    cancellation_allowed: v.cancellationAllowed,
    cancel_until_hours: v.cancelUntilHours ?? 0,
    rsvp_open: v.rsvpOpen,
    remind_7d: v.remind7d,
    remind_24h: v.remind24h,
    remind_1h: v.remind1h,
    theme: v.theme,
    contact_name: v.contactName,
    contact_email: v.contactEmail || null,
    contact_phone: v.contactPhone || null,
    link_url: v.linkUrl || null,
    featured: v.featured,
  };
  // A published event's time changes only through Reschedule.
  if (!published) {
    data.starts_at = zonedToUtc(v.startsAt, v.timezone);
    data.ends_at = zonedToUtc(v.endsAt, v.timezone);
  }
  const { data: id, error } = await rpc("save_event", {
    p_post_id: postId,
    p_organisation_id: postId ? null : organisationId,
    p_data: data,
  });
  if (error) return { status: "error", message: eventErrorMessage(error.message) };
  const base = basePath(formData);
  revalidateEvents(base, String(id));
  redirect(`${base}/${id}?saved=1`);
}

/** Perqly admins: create an event for Perqly at a school (its Perqly organisation is made on first use). */
export async function startPerqlyEvent(_prev: FormState, formData: FormData): Promise<FormState> {
  const institution = uuid.safeParse(formData.get("institutionId"));
  if (!institution.success) return { status: "error", message: "Choose a school." };
  if (!hasSupabaseEnv()) return unavailable;
  const { data, error } = await rpc("admin_perqly_organisation", { p_institution_id: institution.data });
  if (error) return { status: "error", message: eventErrorMessage(error.message) };
  redirect(`/admin/events/new?org=${data}`);
}

// Lifecycle ---------------------------------------------------------------------------------------

const LIFECYCLE = {
  publish: { fn: "publish_event", done: "Published. Students at the school can now find it." },
  unpublish: { fn: "unpublish_event", done: "Back to draft." },
  archive: { fn: "archive_event", done: "Archived." },
  complete: { fn: "complete_event", done: "Marked as completed." },
} as const;

export async function eventLifecycle(_prev: FormState, formData: FormData): Promise<FormState> {
  const postId = uuid.safeParse(formData.get("postId"));
  const step = str(formData.get("step")) as keyof typeof LIFECYCLE;
  if (!postId.success || !(step in LIFECYCLE)) return { status: "error", message: "Reload the page and try again." };
  if (!hasSupabaseEnv()) return unavailable;
  const args: Record<string, unknown> = { p_post_id: postId.data };
  if (step === "complete") args.p_mark_no_shows = on(formData, "markNoShows");
  const { error } = await rpc(LIFECYCLE[step].fn, args);
  if (error) return { status: "error", message: eventErrorMessage(error.message) };
  revalidateEvents(basePath(formData), postId.data);
  return { status: "success", message: LIFECYCLE[step].done };
}

export async function cancelEvent(_prev: FormState, formData: FormData): Promise<FormState> {
  const postId = uuid.safeParse(formData.get("postId"));
  const reason = str(formData.get("reason")).trim();
  if (!postId.success) return { status: "error", message: "Reload the page and try again." };
  if (reason.length < 3 || reason.length > 500)
    return { status: "error", fieldErrors: { reason: "Say why, in 3 to 500 characters. Students will see it." } };
  if (!hasSupabaseEnv()) return unavailable;
  const { error } = await rpc("cancel_event", { p_post_id: postId.data, p_reason: reason });
  if (error) return { status: "error", message: eventErrorMessage(error.message) };
  revalidateEvents(basePath(formData), postId.data);
  return { status: "success", message: "Cancelled. Everyone registered has been told." };
}

export async function rescheduleEvent(_prev: FormState, formData: FormData): Promise<FormState> {
  const postId = uuid.safeParse(formData.get("postId"));
  const tz = str(formData.get("timezone")) || "Africa/Accra";
  const starts = zonedToUtc(str(formData.get("startsAt")), tz);
  const endsRaw = str(formData.get("endsAt"));
  const ends = endsRaw ? zonedToUtc(endsRaw, tz) : null;
  const closesRaw = str(formData.get("registrationClosesAt"));
  const closes = closesRaw ? zonedToUtc(closesRaw, tz) : null;
  if (!postId.success) return { status: "error", message: "Reload the page and try again." };
  if (!starts) return { status: "error", fieldErrors: { startsAt: "Pick the new start." } };
  if (endsRaw && !ends) return { status: "error", fieldErrors: { endsAt: "Pick a valid end." } };
  if (!hasSupabaseEnv()) return unavailable;
  const { error } = await rpc("reschedule_event", {
    p_post_id: postId.data,
    p_starts_at: starts,
    p_ends_at: ends,
    p_registration_closes_at: closes,
  });
  if (error) return { status: "error", message: eventErrorMessage(error.message) };
  revalidateEvents(basePath(formData), postId.data);
  return { status: "success", message: "Rescheduled. Everyone registered has been told the new time." };
}

export async function duplicateEvent(_prev: FormState, formData: FormData): Promise<FormState> {
  const postId = uuid.safeParse(formData.get("postId"));
  if (!postId.success) return { status: "error", message: "Reload the page and try again." };
  if (!hasSupabaseEnv()) return unavailable;
  const { data, error } = await rpc("duplicate_event", { p_post_id: postId.data });
  if (error) return { status: "error", message: eventErrorMessage(error.message) };
  const base = basePath(formData);
  revalidateEvents(base);
  redirect(`${base}/${data}/edit`);
}

export async function deleteEvent(_prev: FormState, formData: FormData): Promise<FormState> {
  const postId = uuid.safeParse(formData.get("postId"));
  if (!postId.success) return { status: "error", message: "Reload the page and try again." };
  if (!hasSupabaseEnv()) return unavailable;
  const { error } = await rpc("delete_event", { p_post_id: postId.data });
  if (error) return { status: "error", message: eventErrorMessage(error.message) };
  const base = basePath(formData);
  revalidateEvents(base);
  redirect(base);
}

// Registrations -----------------------------------------------------------------------------------

export async function decideRegistration(_prev: FormState, formData: FormData): Promise<FormState> {
  const postId = uuid.safeParse(formData.get("postId"));
  const userId = uuid.safeParse(formData.get("userId"));
  const approve = formData.get("decision") === "approve";
  const note = str(formData.get("note")).trim();
  if (!postId.success || !userId.success) return { status: "error", message: "Reload the page and try again." };
  if (note && (note.length < 2 || note.length > 300)) return { status: "error", message: eventErrorMessage("note_invalid") };
  if (!hasSupabaseEnv()) return unavailable;
  const { data, error } = await rpc("decide_event_registration", {
    p_post_id: postId.data,
    p_user_id: userId.data,
    p_approve: approve,
    p_note: note || null,
  });
  if (error) return { status: "error", message: eventErrorMessage(error.message) };
  revalidateEvents(basePath(formData), postId.data);
  const status = (data as { status?: string } | null)?.status;
  return {
    status: "success",
    message:
      status === "confirmed"
        ? "Approved. They have a ticket."
        : status === "waitlisted"
          ? "Approved onto the waitlist (the event is full)."
          : "Declined.",
  };
}

export async function setQuestions(_prev: FormState, formData: FormData): Promise<FormState> {
  const postId = uuid.safeParse(formData.get("postId"));
  if (!postId.success) return { status: "error", message: "Reload the page and try again." };
  const questions = [0, 1, 2, 3, 4]
    .map((i) => ({
      prompt: str(formData.get(`q${i}`)).trim(),
      kind: formData.get(`k${i}`) === "yes_no" ? "yes_no" : "text",
      required: formData.get(`r${i}`) === "on",
    }))
    .filter((q) => q.prompt !== "");
  if (questions.some((q) => q.prompt.length < 3 || q.prompt.length > 200))
    return { status: "error", message: eventErrorMessage("questions_invalid") };
  if (!hasSupabaseEnv()) return unavailable;
  const { error } = await rpc("set_event_questions", { p_post_id: postId.data, p_questions: questions });
  if (error) return { status: "error", message: eventErrorMessage(error.message) };
  revalidateEvents(basePath(formData), postId.data);
  return { status: "success", message: questions.length ? "Questions saved." : "Questions removed." };
}

export async function sendAnnouncement(_prev: FormState, formData: FormData): Promise<FormState> {
  const postId = uuid.safeParse(formData.get("postId"));
  const title = str(formData.get("title")).trim();
  const body = str(formData.get("body")).trim();
  if (!postId.success) return { status: "error", message: "Reload the page and try again." };
  const errors: Record<string, string> = {};
  if (title.length < 3 || title.length > 100) errors.title = "3 to 100 characters.";
  if (body.length < 3 || body.length > 500) errors.body = "3 to 500 characters.";
  if (Object.keys(errors).length) return { status: "error", fieldErrors: errors };
  if (!hasSupabaseEnv()) return unavailable;
  const { data, error } = await rpc("send_event_announcement", { p_post_id: postId.data, p_title: title, p_body: body });
  if (error) return { status: "error", message: eventErrorMessage(error.message) };
  const n = Number(data ?? 0);
  return { status: "success", message: n === 1 ? "Sent to 1 person." : `Sent to ${n} people.` };
}

export async function setDoorHelper(_prev: FormState, formData: FormData): Promise<FormState> {
  const postId = uuid.safeParse(formData.get("postId"));
  const userId = uuid.safeParse(formData.get("userId"));
  const add = formData.get("add") === "1";
  if (!postId.success || !userId.success) return { status: "error", message: "Choose a person." };
  if (!hasSupabaseEnv()) return unavailable;
  const { error } = await rpc("set_event_door_helper", { p_post_id: postId.data, p_user_id: userId.data, p_add: add });
  if (error) return { status: "error", message: eventErrorMessage(error.message) };
  revalidateEvents(basePath(formData), postId.data);
  return { status: "success", message: add ? "Added. They can scan tickets for this event." : "Removed." };
}

// The door: manual lookup ---------------------------------------------------------------------------

export type DoorSearchState = {
  status: "idle" | "error" | "results" | "checked_in";
  message?: string;
  query?: string;
  people?: { user_id: string; name: string; status: string; code: string | null; checked_in_at: string | null }[];
};

export async function doorSearch(_prev: DoorSearchState, formData: FormData): Promise<DoorSearchState> {
  const postId = uuid.safeParse(formData.get("postId"));
  const query = str(formData.get("query")).trim();
  const userId = str(formData.get("userId"));
  if (!postId.success) return { status: "error", message: "Reload the page and try again." };
  if (!hasSupabaseEnv()) return { status: "error", message: "This isn't available in this environment yet." };
  if (userId) {
    if (!uuid.safeParse(userId).success) return { status: "error", message: "Reload the page and try again." };
    const { error } = await rpc("door_check_in_attendee", { p_post_id: postId.data, p_user_id: userId });
    if (error) return { status: "error", message: doorMessage(error.message), query };
    revalidatePath("/organise", "layout");
    return { status: "checked_in", message: "Checked in.", query };
  }
  if (query.length < 2 || query.length > 60) return { status: "error", message: "Type at least two letters of their name.", query };
  const { data, error } = await rpc("door_search_attendees", { p_post_id: postId.data, p_query: query });
  if (error) return { status: "error", message: doorMessage(error.message), query };
  const people = z
    .array(
      z.object({
        user_id: z.uuid(),
        name: z.string(),
        status: z.string(),
        code: z.string().nullable(),
        checked_in_at: z.string().nullable(),
      }),
    )
    .parse(data ?? []);
  return { status: "results", people, query };
}

function doorMessage(raw: string): string {
  if (raw.includes("already_checked_in")) return "Already checked in.";
  if (raw.includes("door_closed")) return "Check-in opens 24 hours before the event and closes when it ends.";
  if (raw.includes("not_verified")) return "This student isn't verified any more, so they can't be checked in.";
  if (raw.includes("ticket_not_found")) return "They don't have a live ticket for this event.";
  if (raw.includes("post_not_found")) return "You can't check people in for this event.";
  return eventErrorMessage(raw);
}
