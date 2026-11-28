import { describe, expect, it } from "vitest";
import { availabilityLabel, dateRange, dateStamp, selectFeatured, timeRange, withoutFeatured } from "@/features/events/discovery";
import { filterHref } from "@/features/events/components/discover-filters";
import { eventCardSchema, readDiscoverFilters, type EventCard } from "@/features/events/student";

let n = 0;
function card(event: Record<string, unknown> = {}): EventCard {
  n += 1;
  return eventCardSchema.parse({
    post_id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    title: `Event ${n}`,
    organisation: "Tech Club",
    event: {
      starts_at: "2026-12-08T18:00:00+00:00",
      ends_at: "2026-12-08T20:00:00+00:00",
      venue: "Main auditorium",
      capacity: null,
      rsvp_open: true,
      going: 0,
      i_am_going: false,
      over: false,
      ticketed: false,
      normal_price: null,
      student_price: null,
      lifecycle: "published",
      timezone: "Africa/Accra",
      event_type: "event",
      format: "physical",
      category: { slug: "technology", name: "Technology" },
      summary: null,
      theme: null,
      featured: false,
      venue_address: null,
      city: null,
      campus: null,
      venue_instructions: null,
      online_platform: null,
      registration_opens_at: null,
      registration_closes_at: null,
      approval_required: false,
      waitlist_enabled: false,
      cancellation_allowed: true,
      audience: "school",
      session_registration: false,
      spaces_left: null,
      waitlist_count: 0,
      cancelled_at: null,
      cancel_reason: null,
      rescheduled_at: null,
      previous_starts_at: null,
      contact: null,
      status: "registration_open",
      phase: "upcoming",
      ...event,
    },
  });
}

const at = (iso: string) => Date.parse(iso);

describe("dateRange", () => {
  it("is open-ended for any time", () => {
    expect(dateRange(undefined, at("2026-12-02T10:00:00Z"))).toEqual({});
  });
  it("covers today from midnight to midnight, Ghana time", () => {
    expect(dateRange("today", at("2026-12-02T23:30:00Z"))).toEqual({
      from: "2026-12-02T00:00:00.000Z",
      to: "2026-12-03T00:00:00.000Z",
    });
  });
  it("uses the event list's own timezone for another zone", () => {
    // 23:30 UTC on 2 Dec is already 00:30 on 3 Dec in Lagos (UTC+1).
    expect(dateRange("today", at("2026-12-02T23:30:00Z"), "Africa/Lagos")).toEqual({
      from: "2026-12-02T23:00:00.000Z",
      to: "2026-12-03T23:00:00.000Z",
    });
  });
  it("finds the coming weekend on a weekday", () => {
    // Wednesday 2 December 2026.
    expect(dateRange("weekend", at("2026-12-02T10:00:00Z"))).toEqual({
      from: "2026-12-05T00:00:00.000Z",
      to: "2026-12-07T00:00:00.000Z",
    });
  });
  it("keeps the weekend under way on Saturday and Sunday", () => {
    const weekend = { from: "2026-12-05T00:00:00.000Z", to: "2026-12-07T00:00:00.000Z" };
    expect(dateRange("weekend", at("2026-12-05T09:00:00Z"))).toEqual(weekend);
    expect(dateRange("weekend", at("2026-12-06T21:00:00Z"))).toEqual(weekend);
  });
  it("crosses the year end", () => {
    // Thursday 31 December 2026.
    expect(dateRange("weekend", at("2026-12-31T12:00:00Z"))).toEqual({
      from: "2027-01-02T00:00:00.000Z",
      to: "2027-01-04T00:00:00.000Z",
    });
  });
  it("keeps the 7 and 31 day windows", () => {
    const now = at("2026-12-02T10:00:00Z");
    expect(dateRange("week", now)).toEqual({ to: "2026-12-09T10:00:00.000Z" });
    expect(dateRange("month", now)).toEqual({ to: "2027-01-02T10:00:00.000Z" });
  });
});

describe("featured", () => {
  it("keeps featured, published, not-over events, soonest first as given, at most five", () => {
    const keep = [1, 2, 3, 4, 5, 6].map(() => card({ featured: true }));
    const cancelled = card({ featured: true, lifecycle: "cancelled", status: "cancelled" });
    const ended = card({ featured: true, over: true, phase: "ended" });
    const plain = card();
    const out = selectFeatured([keep[0], cancelled, keep[1], ended, plain, ...keep.slice(2)]);
    expect(out.map((c) => c.post_id)).toEqual(keep.slice(0, 5).map((c) => c.post_id));
  });
  it("keeps full events: they're still worth seeing, the card says Full", () => {
    const full = card({ featured: true, capacity: 10, spaces_left: 0, status: "full" });
    expect(selectFeatured([full])).toHaveLength(1);
  });
  it("leaves featured events out of the ordinary list", () => {
    const f = card({ featured: true });
    const a = card();
    const b = card();
    expect(withoutFeatured([a, f, b], [f]).map((c) => c.post_id)).toEqual([a.post_id, b.post_id]);
    expect(withoutFeatured([a, b], [])).toEqual([a, b]);
  });
});

describe("availabilityLabel", () => {
  it("speaks about places only when it helps", () => {
    expect(availabilityLabel(card().event)).toBeNull();
    expect(availabilityLabel(card({ going: 40 }).event)).toBe("40 going");
    expect(availabilityLabel(card({ capacity: 50, spaces_left: 3, going: 47 }).event)).toBe("3 places left");
    expect(availabilityLabel(card({ capacity: 50, spaces_left: 1, going: 49 }).event)).toBe("1 place left");
    expect(availabilityLabel(card({ capacity: 50, spaces_left: 30, going: 20 }).event)).toBe("20 going");
    expect(availabilityLabel(card({ capacity: 5, spaces_left: 0, going: 5 }).event)).toBe("Full");
    expect(availabilityLabel(card({ capacity: 5, spaces_left: 0, going: 5, waitlist_enabled: true }).event)).toBe("Full · waitlist open");
    expect(availabilityLabel(card({ lifecycle: "cancelled", going: 5 }).event)).toBeNull();
  });
});

describe("dates on cards", () => {
  it("stamps the day in the event's own timezone", () => {
    expect(dateStamp("2026-12-08T23:30:00Z", "Africa/Accra")).toEqual({ day: "8", month: "Dec", weekday: "Tue" });
    expect(dateStamp("2026-12-08T23:30:00Z", "Africa/Lagos")).toEqual({ day: "9", month: "Dec", weekday: "Wed" });
    expect(dateStamp("2026-12-08T18:00:00Z", "Not/AZone").day).toBe("8");
  });
  it("shows a time range on one day, the start time otherwise", () => {
    expect(timeRange("2026-12-08T18:00:00Z", "2026-12-08T20:00:00Z", "Africa/Accra")).toBe("18:00–20:00");
    expect(timeRange("2026-12-08T18:00:00Z", null, "Africa/Accra")).toBe("18:00");
    expect(timeRange("2026-12-08T09:00:00Z", "2026-12-10T17:00:00Z", "Africa/Accra")).toBe("09:00");
  });
});

describe("filters", () => {
  it("accepts the new date chips and drops unknown values", () => {
    expect(readDiscoverFilters({ when: "today" })).toEqual({ when: "today" });
    expect(readDiscoverFilters({ when: "weekend" })).toEqual({ when: "weekend" });
    expect(readDiscoverFilters({ when: "tomorrow" })).toEqual({});
  });
  it("builds chip links that keep the other filters and drop the page", () => {
    const f = { q: "hack", category: "technology", when: "week" as const };
    expect(filterHref(f, { price: "free" })).toBe("/student/campus/events?q=hack&category=technology&when=week&price=free");
    expect(filterHref(f, { category: undefined })).toBe("/student/campus/events?q=hack&when=week");
    expect(filterHref({}, {})).toBe("/student/campus/events");
  });
});
