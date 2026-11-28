import { describe, expect, it } from "vitest";
import { buildIcs, foldLine, googleCalendarUrl, icsFileName, icsText, icsTime } from "@/features/events/calendar";
import {
  canCancel,
  readAnswers,
  readDiscoverFilters,
  registerView,
  spacesLabel,
  studentEventMessage,
  studentEventSchema,
  type RegistrationState,
  type StudentEvent,
} from "@/features/events/student";

const Q1 = "11111111-1111-4111-8111-111111111111";
const Q2 = "22222222-2222-4222-8222-222222222222";

function ev(over: Partial<StudentEvent> = {}): StudentEvent {
  return studentEventSchema.parse({
    starts_at: "2026-12-08T18:00:00+00:00",
    ends_at: "2026-12-08T20:00:00+00:00",
    venue: "Main auditorium",
    capacity: 2,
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
    category: null,
    summary: null,
    theme: null,
    featured: false,
    venue_address: null,
    city: null,
    campus: null,
    venue_instructions: null,
    online_platform: null,
    registration_opens_at: null,
    registration_closes_at: "2026-12-08T20:00:00+00:00",
    approval_required: false,
    waitlist_enabled: false,
    cancellation_allowed: true,
    audience: "school",
    session_registration: false,
    spaces_left: 2,
    waitlist_count: 0,
    cancelled_at: null,
    cancel_reason: null,
    rescheduled_at: null,
    previous_starts_at: null,
    contact: null,
    status: "registration_open",
    phase: "upcoming",
    registration_open: true,
    ...over,
  });
}

const reg = (status: RegistrationState, extra: Record<string, unknown> = {}) => ({
  my_registration: { status, created_at: "2026-11-28T10:00:00Z", decision_note: null, waitlist_position: null, ...extra },
});

describe("registerView", () => {
  it("offers registration on an open event", () => {
    expect(registerView(ev())).toMatchObject({ kind: "register", label: "Register" });
    expect(registerView(ev({ ticketed: true, normal_price: 5000, student_price: 3000 }))).toMatchObject({ label: "Get ticket" });
  });
  it("asks to attend when approval is needed, even when full", () => {
    expect(registerView(ev({ approval_required: true, spaces_left: 0 }))).toMatchObject({ kind: "register", label: "Ask to attend" });
  });
  it("offers the waitlist when full and the waitlist is on", () => {
    expect(registerView(ev({ spaces_left: 0, waitlist_enabled: true }))).toMatchObject({ label: "Join the waitlist" });
  });
  it("is closed when full without a waitlist", () => {
    expect(registerView(ev({ spaces_left: 0 }))).toEqual({ kind: "closed", reason: "This event is full." });
  });
  it("explains cancelled, ended, not yet open and closed", () => {
    expect(registerView(ev({ lifecycle: "cancelled" }))).toMatchObject({ reason: "This event is cancelled." });
    expect(registerView(ev({ over: true }))).toMatchObject({ reason: "This event has finished." });
    expect(registerView(ev({ status: "published", registration_open: false }))).toMatchObject({
      reason: "Registration hasn't opened yet.",
    });
    expect(registerView(ev({ registration_open: false, status: "registration_closed" }))).toMatchObject({
      reason: "Registration is closed.",
    });
  });
  it("shows the student's own state first, even on a cancelled or full event", () => {
    expect(registerView(ev({ ...reg("confirmed"), spaces_left: 0 }))).toEqual({ kind: "ticket" });
    expect(registerView(ev(reg("pending")))).toEqual({ kind: "pending" });
    expect(registerView(ev(reg("waitlisted", { waitlist_position: 3 })))).toEqual({ kind: "waitlisted", position: 3 });
    expect(registerView(ev({ ...reg("attended"), over: true }))).toEqual({ kind: "attended" });
    expect(registerView(ev(reg("rejected", { decision_note: "Members only" })))).toEqual({ kind: "rejected", note: "Members only" });
  });
  it("lets a student who cancelled register again", () => {
    expect(registerView(ev(reg("cancelled")))).toMatchObject({ kind: "register" });
  });
});

describe("canCancel", () => {
  const now = Date.parse("2026-12-01T12:00:00Z");
  it("allows cancelling a confirmed place before the cut-off", () => {
    expect(canCancel(ev(reg("confirmed")), now)).toBe(true);
    expect(canCancel(ev({ ...reg("confirmed"), cancel_until: "2026-12-08T12:00:00Z" }), now)).toBe(true);
    expect(canCancel(ev({ ...reg("confirmed"), cancel_until: "2026-12-01T11:00:00Z" }), now)).toBe(false);
  });
  it("refuses when the organisers don't allow it, but waitlist and pending can always withdraw", () => {
    expect(canCancel(ev({ ...reg("confirmed"), cancellation_allowed: false }), now)).toBe(false);
    expect(canCancel(ev({ ...reg("waitlisted"), cancellation_allowed: false }), now)).toBe(true);
    expect(canCancel(ev({ ...reg("pending"), cancellation_allowed: false }), now)).toBe(true);
  });
  it("refuses after the event, when attended, or with no registration", () => {
    expect(canCancel(ev({ ...reg("confirmed"), over: true }), now)).toBe(false);
    expect(canCancel(ev(reg("attended")), now)).toBe(false);
    expect(canCancel(ev(), now)).toBe(false);
  });
});

describe("spacesLabel", () => {
  it("counts places", () => {
    expect(spacesLabel(ev({ going: 1, spaces_left: 1 }))).toBe("1 going · 1 place left");
    expect(spacesLabel(ev({ capacity: null, spaces_left: null, going: 4 }))).toBe("4 going");
    expect(spacesLabel(ev({ going: 2, spaces_left: 0 }))).toBe("Full");
    expect(spacesLabel(ev({ going: 2, spaces_left: 0, waitlist_enabled: true, waitlist_count: 3 }))).toBe("Full · 3 on the waitlist");
  });
});

describe("readAnswers", () => {
  it("reads text and yes/no answers and skips blanks", () => {
    const fd = new FormData();
    fd.set(`kind:${Q1}`, "text");
    fd.set(`answer:${Q1}`, "  Level 300 ");
    fd.set(`kind:${Q2}`, "yes_no");
    fd.set(`answer:${Q2}`, "no");
    expect(readAnswers(fd)).toEqual({ [Q1]: "Level 300", [Q2]: false });
    const blank = new FormData();
    blank.set(`answer:${Q1}`, "   ");
    expect(readAnswers(blank)).toEqual({});
  });
  it("rejects a forged field", () => {
    const fd = new FormData();
    fd.set("answer:not-a-uuid", "x");
    expect(readAnswers(fd)).toBeNull();
    const yn = new FormData();
    yn.set(`kind:${Q2}`, "yes_no");
    yn.set(`answer:${Q2}`, "maybe");
    expect(readAnswers(yn)).toBeNull();
  });
});

describe("readDiscoverFilters", () => {
  it("keeps known values and drops the rest", () => {
    expect(readDiscoverFilters({ q: " hack ", category: "technology", format: "online", price: "free", when: "week" })).toEqual({
      q: "hack",
      category: "technology",
      format: "online",
      price: "free",
      when: "week",
    });
    expect(readDiscoverFilters({ category: "Robert'); drop", format: "space", price: "cheap", when: "year" })).toEqual({});
  });
});

describe("studentEventMessage", () => {
  it("turns database errors into plain words", () => {
    expect(studentEventMessage("event_full")).toBe("The event is full.");
    expect(studentEventMessage('{"message":"cancel_too_late"}')).toMatch(/too close to the start/);
    expect(studentEventMessage("registration_not_open")).toBe("Registration hasn't opened yet.");
    expect(studentEventMessage("something new")).toBe("Something went wrong. Try again.");
  });
});

describe("calendar", () => {
  const base = {
    id: "33333333-3333-4333-8333-333333333333",
    title: "Hack night, GCTU; bring laptops",
    startsAt: "2026-12-08T18:00:00+00:00",
    endsAt: "2026-12-08T20:00:00+00:00",
    location: "Main auditorium, GCTU",
    description: "Line one\nLine two",
    url: "https://perqly.app/student/campus/events/33333333-3333-4333-8333-333333333333",
  };
  it("writes UTC times and escapes text", () => {
    expect(icsTime(Date.parse("2026-12-08T18:00:00Z"))).toBe("20261208T180000Z");
    expect(icsText("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
  });
  it("builds a valid single-event calendar", () => {
    const ics = buildIcs(base, Date.parse("2026-11-28T00:00:00Z"))!;
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("DTSTART:20261208T180000Z\r\n");
    expect(ics).toContain("DTEND:20261208T200000Z\r\n");
    expect(ics).toContain("SUMMARY:Hack night\\, GCTU\\; bring laptops");
    expect(ics).toContain("STATUS:CONFIRMED");
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    for (const line of ics.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });
  it("uses 3 hours when there is no end, and marks cancelled events", () => {
    const ics = buildIcs({ ...base, endsAt: null, cancelled: true }, 0)!;
    expect(ics).toContain("DTEND:20261208T210000Z");
    expect(ics).toContain("STATUS:CANCELLED");
    expect(buildIcs({ ...base, startsAt: "not a date" }, 0)).toBeNull();
  });
  it("folds long lines without splitting characters", () => {
    const folded = foldLine("DESCRIPTION:" + "₵".repeat(40));
    for (const part of folded.split("\r\n")) expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
    expect(folded.replace(/\r\n /g, "")).toBe("DESCRIPTION:" + "₵".repeat(40));
  });
  it("builds a Google Calendar link and a safe file name", () => {
    const url = new URL(googleCalendarUrl(base)!);
    expect(url.hostname).toBe("calendar.google.com");
    expect(url.searchParams.get("dates")).toBe("20261208T180000Z/20261208T200000Z");
    expect(url.searchParams.get("location")).toBe("Main auditorium, GCTU");
    expect(icsFileName("TEST: Staging events check")).toBe("test-staging-events-check.ics");
    expect(icsFileName("!!!")).toBe("event.ics");
  });
});
