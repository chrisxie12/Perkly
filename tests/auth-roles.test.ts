import { describe, expect, it } from "vitest";
import { areasFor, decideAccess, defaultDestination, parseUserContext, requiresTwoFactor, type UserContext } from "@/lib/auth/roles";

const base: UserContext = {
  userId: "00000000-0000-4000-8000-000000000001",
  fullName: "Ama Kwarteng",
  firstName: "Ama",
  signupIntent: "student",
  isSuspended: false,
  platformRole: null,
  aal: "aal1",
  institutionRoles: [],
  delegatedInstitutions: [],
  merchantRoles: [],
};
const gctu = { institutionId: "00000000-0000-4000-8000-0000000000aa", shortName: "GCTU" };

describe("parseUserContext", () => {
  it("parses the database function's result and prefers the token's assurance level", () => {
    const ctx = parseUserContext(
      {
        user_id: base.userId,
        full_name: "Ama Kwarteng",
        first_name: "Ama",
        signup_intent: "student",
        is_suspended: false,
        platform_role: "admin",
        aal: "aal1",
        institution_roles: [{ institution_id: gctu.institutionId, short_name: "GCTU", role: "reviewer" }],
      },
      "aal2",
    );
    expect(ctx).toMatchObject({ platformRole: "admin", aal: "aal2", institutionRoles: [{ shortName: "GCTU", role: "reviewer" }] });
  });

  it("rejects malformed data", () => {
    expect(() => parseUserContext({ user_id: "not-a-uuid" })).toThrow();
  });
});

describe("decideAccess", () => {
  it("lets every signed-in user into the student area", () => {
    expect(decideAccess("student", base)).toEqual({ kind: "allow" });
  });

  it("blocks suspended accounts everywhere", () => {
    const ctx = { ...base, isSuspended: true, platformRole: "super_admin" as const, aal: "aal2" as const };
    for (const area of ["student", "merchant", "institution", "admin"] as const) {
      expect(decideAccess(area, ctx)).toEqual({ kind: "suspended" });
    }
  });

  it("keeps people without a reviewer role out of the institution area", () => {
    expect(decideAccess("institution", base)).toEqual({ kind: "forbidden" });
  });

  it("requires two-factor from every institution reviewer and admin", () => {
    for (const role of ["reviewer", "admin"] as const) {
      expect(decideAccess("institution", { ...base, institutionRoles: [{ ...gctu, role }] })).toEqual({ kind: "mfa" });
      expect(decideAccess("institution", { ...base, aal: "aal2", institutionRoles: [{ ...gctu, role }] })).toEqual({ kind: "allow" });
    }
  });

  it("requires a staff role and two-factor for the admin area", () => {
    expect(decideAccess("admin", base)).toEqual({ kind: "forbidden" });
    expect(decideAccess("admin", { ...base, platformRole: "support" })).toEqual({ kind: "mfa" });
    expect(decideAccess("admin", { ...base, platformRole: "support", aal: "aal2" })).toEqual({ kind: "allow" });
  });
});

describe("defaultDestination", () => {
  it("sends students to the student area", () => {
    expect(defaultDestination(base)).toEqual({ kind: "redirect", path: "/student" });
  });

  it("sends merchants to the merchant area", () => {
    expect(defaultDestination({ ...base, signupIntent: "merchant" })).toEqual({ kind: "redirect", path: "/merchant" });
  });

  it("asks people with several roles where to go", () => {
    const ctx = { ...base, platformRole: "admin" as const, institutionRoles: [{ ...gctu, role: "reviewer" as const }] };
    expect(defaultDestination(ctx)).toEqual({ kind: "choose", areas: areasFor(ctx) });
    expect(areasFor(ctx)).toEqual(["student", "institution", "admin"]);
  });
});

describe("institution area two-factor routing (Stage 2 PR 1)", () => {
  const delegated = { institutionId: "00000000-0000-4000-8000-0000000000bb", shortName: "DU" };
  const cases: { name: string; ctx: UserContext }[] = [
    { name: "plain reviewer", ctx: { ...base, institutionRoles: [{ ...gctu, role: "reviewer" }] } },
    { name: "institution admin", ctx: { ...base, institutionRoles: [{ ...gctu, role: "admin" }] } },
    { name: "Perqly reviewer for a delegated school", ctx: { ...base, platformRole: "reviewer", delegatedInstitutions: [delegated] } },
    {
      name: "reviewer who also owns a business",
      ctx: {
        ...base,
        institutionRoles: [{ ...gctu, role: "reviewer" }],
        merchantRoles: [{ merchantId: "00000000-0000-4000-8000-0000000000cc", displayName: "Shop", role: "owner", status: "approved" }],
      },
    },
  ];

  for (const { name, ctx } of cases) {
    it(`${name}: asked for two-factor at aal1, let in at aal2`, () => {
      expect(decideAccess("institution", { ...ctx, aal: "aal1" })).toEqual({ kind: "mfa" });
      expect(decideAccess("institution", { ...ctx, aal: "aal2" })).toEqual({ kind: "allow" });
    });

    it(`${name}: can set up two-factor, so the redirect never loops`, () => {
      expect(requiresTwoFactor(ctx)).toBe(true);
    });
  }

  it("keeps students and business staff out of the institution area and out of two-factor setup", () => {
    expect(decideAccess("institution", base)).toEqual({ kind: "forbidden" });
    expect(requiresTwoFactor(base)).toBe(false);
  });
});
