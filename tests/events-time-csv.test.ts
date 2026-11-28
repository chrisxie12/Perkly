import { describe, expect, it } from "vitest";
import { formatInZone, offsetMinutes, utcToZonedInput, zonedToUtc } from "@/features/events/time";
import { attendeeCsv, csvCell, csvFileName } from "@/features/events/csv";

describe("event times", () => {
  it("Ghana time is UTC", () => {
    expect(zonedToUtc("2026-12-10T18:00", "Africa/Accra")).toBe("2026-12-10T18:00:00.000Z");
    expect(utcToZonedInput("2026-12-10T18:00:00Z", "Africa/Accra")).toBe("2026-12-10T18:00");
  });
  it("other zones convert both ways", () => {
    expect(zonedToUtc("2026-12-10T18:00", "Africa/Lagos")).toBe("2026-12-10T17:00:00.000Z");
    expect(utcToZonedInput("2026-12-10T17:00:00Z", "Africa/Lagos")).toBe("2026-12-10T18:00");
    expect(offsetMinutes(Date.parse("2026-01-15T12:00:00Z"), "America/New_York")).toBe(-300);
    expect(offsetMinutes(Date.parse("2026-07-15T12:00:00Z"), "America/New_York")).toBe(-240);
    expect(zonedToUtc("2027-07-01T09:00", "Europe/London")).toBe("2027-07-01T08:00:00.000Z");
  });
  it("rejects bad input", () => {
    expect(zonedToUtc("", "Africa/Accra")).toBeNull();
    expect(zonedToUtc("10/12/2026 18:00", "Africa/Accra")).toBeNull();
    expect(zonedToUtc("2026-12-10T18:00", "Mars/Base")).toBeNull();
    expect(utcToZonedInput(null, "Africa/Accra")).toBe("");
  });
  it("formats in the event's zone, naming it when not Ghana", () => {
    expect(formatInZone("2026-12-10T18:00:00Z", "Africa/Accra")).toBe("Thu 10 Dec, 18:00");
    expect(formatInZone("2026-12-10T17:00:00Z", "Africa/Lagos")).toBe("Thu 10 Dec, 18:00 (Africa/Lagos)");
  });
});

describe("attendee CSV", () => {
  it("escapes commas, quotes and line breaks", () => {
    expect(csvCell('Ama "AJ" Mensah, Jr')).toBe('"Ama ""AJ"" Mensah, Jr"');
    expect(csvCell("two\nlines")).toBe('"two\nlines"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(true)).toBe("Yes");
  });
  it("defuses spreadsheet formulas", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("+233 20 000 0000")).toBe("'+233 20 000 0000");
    expect(csvCell("@sum")).toBe("'@sum");
  });
  it("builds the file with one column per question", () => {
    const csv = attendeeCsv(
      [{ id: "q1", prompt: "Track?" }],
      [
        {
          name: "Ama",
          institution: "GCTU",
          status: "attended",
          registered_at: "2026-12-01",
          checked_in_at: null,
          ticket_code: "ABCD2345",
          answers: { q1: "AI" },
        },
      ],
    );
    expect(csv.startsWith("﻿Name,School,Status,Registered,Checked in,Ticket code,Track?\r\n")).toBe(true);
    expect(csv).toContain("Ama,GCTU,attended,2026-12-01,,ABCD2345,AI\r\n");
  });
  it("makes a safe file name", () => {
    expect(csvFileName("Hack Night: 2026!")).toBe("hack-night-2026-attendees.csv");
    expect(csvFileName("???")).toBe("event-attendees.csv");
  });
});
