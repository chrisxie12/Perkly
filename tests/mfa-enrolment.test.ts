import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UserContext } from "@/lib/auth/roles";

// Stage 2 PR 1 review (H1): a plain institution reviewer is sent to two-factor,
// so they must be able to set it up there; the redirect after the code stays on
// Perqly.
const base: UserContext = {
  userId: "00000000-0000-4000-8000-000000000001",
  fullName: "Kojo Reviewer",
  firstName: "Kojo",
  signupIntent: "student",
  isSuspended: false,
  platformRole: null,
  aal: "aal1",
  institutionRoles: [],
  delegatedInstitutions: [],
  merchantRoles: [],
};
const gctu = { institutionId: "00000000-0000-4000-8000-0000000000aa", shortName: "GCTU" };

let current: UserContext | null = base;
const enroll = vi.fn(async () => ({
  data: { id: "factor-1", totp: { qr_code: "data:image/svg+xml;utf8,qr", secret: "SECRET" } },
  error: null,
}));
const challengeAndVerify = vi.fn(async () => ({ error: null }));
const redirected: string[] = [];

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    redirected.push(to);
    throw new Error(`NEXT_REDIRECT:${to}`);
  },
}));
vi.mock("@/lib/env", () => ({ hasSupabaseEnv: () => true }));
vi.mock("@/lib/auth/origin", () => ({ getRequestOrigin: async () => "http://localhost:3000" }));
vi.mock("@/lib/auth/session", () => ({ getUserContext: async () => current }));
vi.mock("@/features/auth/terms", () => ({ recordTermsAcceptance: async () => {} }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      mfa: {
        listFactors: async () => ({ data: { all: [], totp: [] } }),
        unenroll: async () => ({ error: null }),
        enroll,
        challengeAndVerify,
      },
    },
  }),
}));

const { startTotpEnrollment, verifyTotp } = await import("@/features/auth/actions");

beforeEach(() => {
  current = base;
  redirected.length = 0;
  enroll.mockClear();
});

describe("authenticator setup", () => {
  it("lets a plain institution reviewer start setup and get a QR code", async () => {
    current = { ...base, institutionRoles: [{ ...gctu, role: "reviewer" }] };
    const result = await startTotpEnrollment();
    expect(result).toEqual({ ok: true, enrollment: { factorId: "factor-1", qrCode: "data:image/svg+xml;utf8,qr", secret: "SECRET" } });
    expect(enroll).toHaveBeenCalledTimes(1);
  });

  it("lets an institution admin and Perqly staff start setup too", async () => {
    for (const ctx of [
      { ...base, institutionRoles: [{ ...gctu, role: "admin" as const }] },
      { ...base, platformRole: "reviewer" as const },
    ]) {
      current = ctx;
      expect((await startTotpEnrollment()).ok).toBe(true);
    }
  });

  it("refuses a plain student, without touching Supabase Auth", async () => {
    const result = await startTotpEnrollment();
    expect(result.ok).toBe(false);
    expect(enroll).not.toHaveBeenCalled();
  });

  it("refuses when nobody is signed in", async () => {
    current = null;
    expect((await startTotpEnrollment()).ok).toBe(false);
    expect(enroll).not.toHaveBeenCalled();
  });
});

describe("after the code, the redirect stays on Perqly", () => {
  const submit = async (next: string) => {
    const form = new FormData();
    form.set("factorId", "00000000-0000-4000-8000-0000000000ff");
    form.set("code", "123456");
    form.set("next", next);
    redirected.length = 0;
    await verifyTotp({ status: "idle" }, form).catch(() => {});
    return redirected.at(-1);
  };

  it("returns a reviewer to the review area", async () => {
    expect(await submit("/institution/reviews")).toBe("/auth/continue?next=%2Finstitution%2Freviews");
  });

  it("ignores off-site and protocol-relative destinations", async () => {
    for (const evil of ["https://evil.example/", "//evil.example/", "/\\evil.example", "javascript:alert(1)"]) {
      expect(await submit(evil)).toBe("/auth/continue");
    }
  });
});
