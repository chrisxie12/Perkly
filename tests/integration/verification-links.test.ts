import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BUCKET, prepare, setPartnerReview, type Fixture } from "./setup";

// Deactivation PR, gates 3 and 4, against real Storage on the local stack.
// Switching partner review off stops new document links at once. A link already issued
// is a signed token Storage checks by itself, so it keeps working until it expires: that is
// the 5-minute window accepted on 10 Dec 2026. Here links last 5 seconds so the test can
// watch one expire; the real 300-second link is checked once on staging.

const LINK_SECONDS = 5;
let f: Fixture;
let idCardPath: string;

async function status(url: string) {
  const res = await fetch(url);
  await res.arrayBuffer();
  return res.status;
}

beforeAll(async () => {
  f = await prepare();
});
afterAll(() => setPartnerReview(true));

describe("partner reviewer (aal2 and a verified TOTP)", () => {
  it("gets the document paths and a working link while partner review is on", async () => {
    const { data, error } = await f.partner.client.rpc("get_verification_document_paths", { p_application_id: f.applicationId });
    expect(error).toBeNull();
    idCardPath = (data as { id_card: string }).id_card;
    expect(idCardPath).toMatch(new RegExp(`^${f.student.id}/`));
    const link = await f.partner.client.storage.from(BUCKET).createSignedUrl(idCardPath, LINK_SECONDS);
    expect(link.error).toBeNull();
    expect(await status(link.data!.signedUrl)).toBe(200);
  });

  it("after switch-off: no new link, an issued link works only until it expires", async () => {
    const issued = await f.partner.client.storage.from(BUCKET).createSignedUrl(idCardPath, LINK_SECONDS);
    expect(issued.error).toBeNull();
    setPartnerReview(false);

    // The documented residual risk: the already-issued link still downloads before expiry.
    expect(await status(issued.data!.signedUrl)).toBe(200);

    // No new link and no paths can be had.
    const again = await f.partner.client.storage.from(BUCKET).createSignedUrl(idCardPath, LINK_SECONDS);
    expect(again.error).not.toBeNull();
    const paths = await f.partner.client.rpc("get_verification_document_paths", { p_application_id: f.applicationId });
    expect(paths.error?.message).toContain("forbidden");

    // After expiry the same link is refused.
    await new Promise((r) => setTimeout(r, (LINK_SECONDS + 1) * 1000));
    expect(await status(issued.data!.signedUrl)).not.toBe(200);
  });

  it("switching back on restores new links", async () => {
    setPartnerReview(true);
    const { error } = await f.partner.client.rpc("get_verification_document_paths", { p_application_id: f.applicationId });
    expect(error).toBeNull();
    const link = await f.partner.client.storage.from(BUCKET).createSignedUrl(idCardPath, LINK_SECONDS);
    expect(link.error).toBeNull();
    expect(await status(link.data!.signedUrl)).toBe(200);
  });
});

describe("support staff (aal2) reach no document by any route", () => {
  it("no paths, no application rows, no file list and no link", async () => {
    const paths = await f.support.client.rpc("get_verification_document_paths", { p_application_id: f.applicationId });
    expect(paths.error?.message).toContain("forbidden");
    const rows = await f.support.client.from("student_verifications").select("id").eq("id", f.applicationId);
    expect(rows.data ?? []).toHaveLength(0);
    const list = await f.support.client.storage.from(BUCKET).list(f.student.id);
    expect(list.data ?? []).toHaveLength(0);
    const link = await f.support.client.storage.from(BUCKET).createSignedUrl(idCardPath, LINK_SECONDS);
    expect(link.error).not.toBeNull();
  });

  it("gets only the masked summary", async () => {
    const { data, error } = await f.support.client.rpc("support_application_summary", { p_application_id: f.applicationId });
    expect(error).toBeNull();
    const row = (data as Record<string, unknown>[])[0];
    expect(String(row.id_number_last2)).toHaveLength(2);
    expect(JSON.stringify(row)).not.toContain(".webp");
  });
});

describe("Perqly reviewer (aal2) on a partner institution", () => {
  it("gets no link for an institution that hasn't delegated review", async () => {
    const paths = await f.perqlyReviewer.client.rpc("get_verification_document_paths", { p_application_id: f.applicationId });
    expect(paths.error?.message).toContain("forbidden");
    const link = await f.perqlyReviewer.client.storage.from(BUCKET).createSignedUrl(idCardPath, LINK_SECONDS);
    expect(link.error).not.toBeNull();
  });
});
