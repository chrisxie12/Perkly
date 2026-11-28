import "server-only";
import { z } from "zod";
import { hasSupabaseEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import {
  analyticsSchema,
  attendeeSchema,
  categorySchema,
  eventEditSchema,
  eventPageSchema,
  manageCardSchema,
  overviewSchema,
  scannableSchema,
  type Attendee,
  type EventAnalytics,
  type EventCategory,
  type EventEditExtras,
  type EventPage,
  type EventsOverview,
  type ManageCard,
  type ScannableEvent,
} from "./model";
import {
  eventCardSchema,
  studentEventPageSchema,
  type DiscoverFilters,
  type EventCard,
  type MyEventTab,
  type StudentEventPage,
} from "./student";
import { dateRange } from "./discovery";

// Every function here goes through the database's own checks: what comes back is only what
// the caller may see. A null means "not allowed or not found".

export type EventFilters = {
  q?: string;
  institution_id?: string;
  category?: string;
  lifecycle?: string;
  status?: string;
  from?: string;
  to?: string;
  sort?: "starts_at" | "created" | "registrations";
};

export async function getManagedEvents(filters: EventFilters = {}): Promise<ManageCard[]> {
  if (!hasSupabaseEnv()) return [];
  const supabase = await createClient();
  const clean = Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== undefined && v !== ""));
  const { data, error } = await supabase.rpc("manage_events_list", { p_filters: clean });
  if (error) throw new Error(`manage_events_list failed (${error.code ?? "unknown"})`);
  return z.array(manageCardSchema).parse(data ?? []);
}

export async function getEventsOverview(): Promise<EventsOverview | null> {
  if (!hasSupabaseEnv()) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_events_overview");
  if (error || !data) return null;
  return overviewSchema.parse(data);
}

export async function getEventCategories(): Promise<EventCategory[]> {
  if (!hasSupabaseEnv()) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("event_categories");
  if (error) return [];
  return z.array(categorySchema).parse(data ?? []);
}

export async function getEventPage(postId: string): Promise<EventPage | null> {
  if (!hasSupabaseEnv() || !z.uuid().safeParse(postId).success) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("event_page", { p_post_id: postId });
  if (error || !data) return null;
  const parsed = eventPageSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

export type EventEditorData = EventEditExtras & { helpers: { user_id: string; name: string }[] | null };

export async function getEventForEditor(postId: string): Promise<EventEditorData | null> {
  if (!hasSupabaseEnv() || !z.uuid().safeParse(postId).success) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("event_for_editor", { p_post_id: postId });
  if (error || !data) return null;
  const parsed = eventEditSchema.extend({ helpers: z.array(z.object({ user_id: z.uuid(), name: z.string() })).nullable() }).safeParse(data);
  return parsed.success ? parsed.data : null;
}

export async function getEventAttendees(postId: string): Promise<Attendee[] | null> {
  if (!hasSupabaseEnv()) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("event_attendees", { p_post_id: postId, p_status: null });
  if (error) return null;
  return z.array(attendeeSchema).parse(data ?? []);
}

export async function getEventAnalytics(postId: string): Promise<EventAnalytics | null> {
  if (!hasSupabaseEnv()) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("event_analytics", { p_post_id: postId });
  if (error || !data) return null;
  const parsed = analyticsSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

export async function getScannableEvents(): Promise<ScannableEvent[]> {
  if (!hasSupabaseEnv()) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_scannable_events");
  if (error) return [];
  return z.array(scannableSchema).parse(data ?? []);
}

/** Campuses of a school, for the venue's campus picker. */
export async function getCampuses(institutionId: string): Promise<{ id: string; name: string }[]> {
  if (!hasSupabaseEnv()) return [];
  const supabase = await createClient();
  const { data } = await supabase.from("campuses").select("id, name").eq("institution_id", institutionId).order("name");
  return (data ?? []) as { id: string; name: string }[];
}

// Students ----------------------------------------------------------------------------------------

/** The event as a student sees it: only what they may see, with their own registration. */
export async function getStudentEventPage(postId: string): Promise<StudentEventPage | null> {
  if (!hasSupabaseEnv() || !z.uuid().safeParse(postId).success) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("event_page", { p_post_id: postId });
  if (error || !data) return null;
  const parsed = studentEventPageSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

export type DiscoverCursor = { at: string; id: string };

export type Loaded<T> = { ok: true; data: T } | { ok: false };

/**
 * Events the student may attend, soonest first, 30 at a time. `featured` asks only for featured
 * ones. Reads the clock: call after connection(). `ok: false` means the database didn't answer,
 * so the page can say so instead of "no events".
 */
export async function discoverEvents(
  filters: DiscoverFilters,
  after?: DiscoverCursor | null,
  options: { featured?: boolean } = {},
): Promise<Loaded<EventCard[]>> {
  if (!hasSupabaseEnv()) return { ok: true, data: [] };
  const supabase = await createClient();
  const p: Record<string, string | boolean> = { ...dateRange(filters.when, Date.now()) };
  if (filters.q) p.q = filters.q;
  if (filters.category) p.category = filters.category;
  if (filters.format) p.format = filters.format;
  if (filters.price) p.price = filters.price;
  if (options.featured) p.featured = true;
  const { data, error } = await supabase.rpc("discover_events", {
    p_filters: p,
    ...(after ? { p_after_at: after.at, p_after_id: after.id } : {}),
  });
  if (error) return { ok: false };
  const parsed = z.array(eventCardSchema).safeParse(data ?? []);
  return parsed.success ? { ok: true, data: parsed.data } : { ok: false };
}

export async function getMyRegistrations(tab: MyEventTab): Promise<EventCard[]> {
  if (!hasSupabaseEnv()) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_event_registrations", { p_tab: tab });
  if (error) return [];
  return z.array(eventCardSchema).parse(data ?? []);
}
