/**
 * The attendee CSV. Values that a spreadsheet would run as a formula (=, +, -, @, tab, return)
 * get a leading apostrophe, so an answer like "=HYPERLINK(...)" can't do anything when opened.
 */

export type ExportRow = {
  name: string;
  institution: string | null;
  status: string;
  registered_at: string;
  checked_in_at: string | null;
  ticket_code: string | null;
  answers: Record<string, unknown>;
};
export type ExportQuestion = { id: string; prompt: string };

export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? "" : typeof value === "boolean" ? (value ? "Yes" : "No") : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function attendeeCsv(questions: ExportQuestion[], rows: ExportRow[]): string {
  const header = ["Name", "School", "Status", "Registered", "Checked in", "Ticket code", ...questions.map((q) => q.prompt)];
  const lines = rows.map((r) => [
    r.name,
    r.institution,
    r.status,
    r.registered_at,
    r.checked_in_at,
    r.ticket_code,
    ...questions.map((q) => r.answers?.[q.id]),
  ]);
  // A byte-order mark so Excel reads the names' accents correctly.
  return "﻿" + [header, ...lines].map((line) => line.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** A safe file name from the event title: "hack-night-attendees.csv". */
export function csvFileName(title: string): string {
  const slug = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 50);
  return `${slug || "event"}-attendees.csv`;
}
