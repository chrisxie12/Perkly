import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Deactivation PR, gate 7b (routes, navigation, paused areas). The database refuses every
// paused action on its own; these tests check that the app hides the same things.

vi.mock("server-only", () => ({}));
const rpc = vi.fn();
vi.mock("@/lib/env", () => ({ hasSupabaseEnv: () => true }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
// The inbox's data sources.
const listMyConversations = vi.fn();
const listFriendChats = vi.fn();
vi.mock("@/features/chat/queries", () => ({ listMyConversations: () => listMyConversations() }));
vi.mock("@/features/friends/queries", () => ({ listFriendChats: () => listFriendChats() }));
vi.mock("@/features/offers/queries", () => ({ getCoverPhotos: async () => new Map() }));
vi.mock("@/features/chat/room/server", () => ({ getMyChatPrefs: async () => [] }));

const { parseFeatureSwitches, notFoundUnlessDeals, PILOT_DEFAULTS } = await import("@/features/platform/switches");
const { navFor } = await import("@/lib/navigation/config");
const { decideAccess } = await import("@/lib/auth/roles");
const { loadInbox } = await import("@/features/chat/inbox");
import type { NavContext } from "@/lib/navigation/config";
import type { UserContext } from "@/lib/auth/roles";

const ctx: UserContext = {
  userId: "00000000-0000-4000-8000-000000000001",
  fullName: "Ama Mensah",
  firstName: "Ama",
  signupIntent: null,
  isSuspended: false,
  platformRole: null,
  aal: "aal2",
  institutionRoles: [],
  delegatedInstitutions: [],
  merchantRoles: [],
};
const hrefs = (n: NavContext, area: "student" | "admin" = "student") => navFor(area, n).groups.flatMap((g) => g.items.map((i) => i.href));

const DEAL_PAGES = [
  "src/app/student/offers/[id]/page.tsx",
  "src/app/student/merchants/[slug]/page.tsx",
  "src/app/student/merchants/[slug]/book/page.tsx",
  "src/app/student/map/page.tsx",
  "src/app/student/history/page.tsx",
  "src/app/student/favourites/page.tsx",
  "src/app/student/scan/page.tsx",
  "src/app/student/scan/code/page.tsx",
  "src/app/student/redeem/[id]/page.tsx",
  "src/app/student/problems/page.tsx",
  "src/app/student/problems/new/page.tsx",
];

beforeEach(() => {
  rpc.mockReset();
  listMyConversations.mockReset();
  listFriendChats.mockReset();
});

describe("reading the switches", () => {
  it("maps the database's answer", () => {
    expect(parseFeatureSwitches({ friends: true, bookings: false, campus: false, deals: true, partner_review: false })).toEqual({
      friends: true,
      bookings: false,
      campus: false,
      deals: true,
      partnerReview: false,
      socialOnboarding: false,
    });
    expect(
      parseFeatureSwitches({ friends: false, bookings: false, campus: false, deals: false, partner_review: false, social_onboarding: true })
        .socialOnboarding,
    ).toBe(true);
  });
  it("reads anything unexpected as everything off, Deals and partner review included", () => {
    expect(parseFeatureSwitches(null)).toEqual(PILOT_DEFAULTS);
    expect(parseFeatureSwitches({ friends: true, bookings: true, campus: true })).toEqual(PILOT_DEFAULTS);
    expect(parseFeatureSwitches({ friends: true, bookings: true, campus: true, deals: "1", partner_review: 1 })).toEqual(PILOT_DEFAULTS);
    expect(PILOT_DEFAULTS.deals).toBe(false);
    expect(PILOT_DEFAULTS.partnerReview).toBe(false);
  });
});

describe("Deals pages answer not found while Deals are paused", () => {
  it("not found when Deals are off", async () => {
    rpc.mockResolvedValue({ data: { friends: false, bookings: false, campus: false, deals: false, partner_review: true }, error: null });
    await expect(notFoundUnlessDeals()).rejects.toThrow("NEXT_NOT_FOUND");
  });
  it("not found when the switches can't be read (fail closed)", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "network" } });
    await expect(notFoundUnlessDeals()).rejects.toThrow("NEXT_NOT_FOUND");
  });
  it("renders when Deals are on", async () => {
    rpc.mockResolvedValue({ data: { friends: false, bookings: false, campus: false, deals: true, partner_review: true }, error: null });
    await expect(notFoundUnlessDeals()).resolves.toBeUndefined();
  });
  it.each(DEAL_PAGES)("%s checks the switch before anything else", (file) => {
    const src = readFileSync(file, "utf8");
    expect(src).toMatch(/export default async function [^\n]*\{\n {2}await notFoundUnlessDeals\(\);\n/);
  });
  it("leaves the student Home and the friend chat pages alone", () => {
    expect(readFileSync("src/app/student/page.tsx", "utf8")).not.toContain("notFoundUnlessDeals");
    expect(readFileSync("src/app/student/friends/chat/[id]/page.tsx", "utf8")).not.toContain("notFoundUnlessDeals");
    expect(readFileSync("src/app/student/messages/page.tsx", "utf8")).not.toContain("notFoundUnlessDeals");
  });
});

describe("student navigation", () => {
  const student: NavContext = { ctx, verification: "verified" };
  it("shows the deal places while Deals are on", () => {
    expect(hrefs({ ...student, deals: true })).toEqual(
      expect.arrayContaining(["/student/map", "/student/history", "/student/favourites", "/student/problems", "/student/scan"]),
    );
  });
  it("hides Explore, My Deals, Saved shops, Problem reports and Scan while Deals are off", () => {
    const off = hrefs({ ...student, deals: false });
    for (const href of ["/student/map", "/student/history", "/student/favourites", "/student/problems", "/student/scan"]) {
      expect(off).not.toContain(href);
    }
  });
  it("keeps Home, Chats, Notifications and Resources while Deals are off, and hides Deals verification", () => {
    expect(hrefs({ ...student, deals: false })).toEqual(
      expect.arrayContaining(["/student", "/student/messages", "/student/notifications", "/student/resources"]),
    );
    expect(hrefs({ ...student, deals: false })).not.toContain("/student/verify");
  });
  it("hides Bookings by its own switch", () => {
    expect(hrefs({ ...student, deals: true, bookings: false })).not.toContain("/student/bookings");
    expect(hrefs({ ...student, deals: true, bookings: true })).toContain("/student/bookings");
  });
});

describe("staff navigation", () => {
  const staff: NavContext = { ctx: { ...ctx, platformRole: "admin" } };
  it("groups the Deals pages under one paused heading while Deals are off", () => {
    const nav = navFor("admin", { ...staff, deals: false });
    const paused = nav.groups.find((g) => g.label === "Paused: Deals");
    expect(paused?.items.map((i) => i.href)).toEqual([
      "/admin/merchants",
      "/admin/offers",
      "/admin/redemptions",
      "/admin/disputes",
      "/admin/rating-reports",
    ]);
    const elsewhere = nav.groups.filter((g) => g.label !== "Paused: Deals").flatMap((g) => g.items.map((i) => i.href));
    expect(elsewhere).not.toContain("/admin/merchants");
  });
  it("has no paused heading while Deals are on", () => {
    expect(navFor("admin", { ...staff, deals: true }).groups.some((g) => g.label === "Paused: Deals")).toBe(false);
  });
});

describe("paused areas", () => {
  const on = { deals: true, partnerReview: true };
  it("shows the business area a paused notice while Deals are off", () => {
    const owner: UserContext = {
      ...ctx,
      merchantRoles: [{ merchantId: "m", displayName: "Fresh Fade", role: "owner", status: "approved" }],
    };
    expect(decideAccess("merchant", owner, { ...on, deals: false })).toEqual({ kind: "paused", feature: "deals" });
    expect(decideAccess("merchant", owner, on)).toEqual({ kind: "allow" });
  });
  it("shows school partners a paused notice while partner review is off, but not Perqly staff", () => {
    const reviewer: UserContext = { ...ctx, institutionRoles: [{ institutionId: "i", shortName: "GCTU", role: "reviewer" }] };
    expect(decideAccess("institution", reviewer, { ...on, partnerReview: false })).toEqual({ kind: "paused", feature: "partner_review" });
    expect(decideAccess("institution", reviewer, on)).toEqual({ kind: "allow" });
    const staff: UserContext = { ...ctx, platformRole: "admin", delegatedInstitutions: [{ institutionId: "i", shortName: "GCTU" }] };
    expect(decideAccess("institution", staff, { ...on, partnerReview: false })).toEqual({ kind: "allow" });
  });
  it("keeps suspension ahead of a pause", () => {
    expect(decideAccess("merchant", { ...ctx, isSuspended: true }, { ...on, deals: false })).toEqual({ kind: "suspended" });
  });
});

describe("the shared Chats inbox", () => {
  const friendChat = {
    id: "f1",
    friend_name: "Kofi",
    last_message_preview: "Hi",
    last_from_me: false,
    last_message_at: "2026-12-10T10:00:00Z",
    unread: 0,
    can_send: true,
  };
  const shopChat = {
    id: "s1",
    title: "Fresh Fade",
    href: "/student/messages/s1",
    merchant_id: "m1",
    last_message_preview: "Open Sunday?",
    last_sender: "student",
    last_message_at: "2026-12-10T11:00:00Z",
    unread: 0,
    blocked: false,
  };
  it("leaves out business conversations while Deals are off, keeping friend chats", async () => {
    listFriendChats.mockResolvedValue([friendChat]);
    listMyConversations.mockResolvedValue([shopChat]);
    const items = await loadInbox(true, false);
    expect(items.map((i) => i.kind)).toEqual(["friend"]);
    expect(listMyConversations).not.toHaveBeenCalled();
  });
  it("shows both while Deals are on", async () => {
    listFriendChats.mockResolvedValue([friendChat]);
    listMyConversations.mockResolvedValue([shopChat]);
    const items = await loadInbox(true, true);
    expect(items.map((i) => i.kind).sort()).toEqual(["friend", "shop"]);
  });
  it("keeps a business thread readable but closes its composer while Deals are off", () => {
    const page = readFileSync("src/app/student/messages/[id]/page.tsx", "utf8");
    expect(page).toContain("const paused = !switches.deals;");
    expect(page).toContain("blocked={paused || chat.blocked || youBlocked}");
  });
});
