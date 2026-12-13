import { beforeEach, describe, expect, it, vi } from "vitest";

// Social onboarding, part 1: the actions check input before calling the database and turn its
// refusals into plain messages. The rules themselves live in the database (pgTAP 056).

vi.mock("server-only", () => ({}));
const rpc = vi.fn();
vi.mock("@/lib/env", () => ({ hasSupabaseEnv: () => true }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
const redirect = vi.fn((url: string) => {
  throw new Error(`REDIRECT ${url}`);
});
vi.mock("next/navigation", () => ({ redirect: (url: string) => redirect(url), notFound: () => undefined }));

const actions = await import("@/features/onboarding/actions");
const { OnboardingGate } = await import("@/features/onboarding/components/onboarding-gate");

const refuse = (message: string) => ({ data: null, error: { message } });

beforeEach(() => {
  rpc.mockReset();
  redirect.mockClear();
});

describe("onboarding actions", () => {
  it("rejects a malformed birthday without calling the database", async () => {
    expect(await actions.confirmAdult("14/03/2006")).toEqual({ ok: false, message: expect.stringContaining("birthday") });
    expect(rpc).not.toHaveBeenCalled();
  });
  it("passes under_18 through so the flow can show its stop screen", async () => {
    rpc.mockResolvedValueOnce(refuse("under_18"));
    expect(await actions.confirmAdult("2010-01-01")).toEqual({ ok: false, message: "under_18" });
    expect(rpc).toHaveBeenCalledWith("confirm_adult", { p_birthday: "2010-01-01" });
  });
  it("explains a taken username", async () => {
    rpc.mockResolvedValueOnce(refuse("username_taken"));
    expect(await actions.saveIdentity("Ama", "ama")).toEqual({ ok: false, message: "That one's taken. Try another." });
  });
  it("needs a real school id for the university path", async () => {
    expect(await actions.savePath("university", "not-a-uuid")).toEqual({ ok: false, message: "Pick your school from the list." });
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValueOnce({ data: null, error: null });
    expect(await actions.savePath("shs_graduate", "ignored")).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith("save_social_path", { p_path: "shs_graduate", p_institution_id: null });
  });
  it("tells Freshers their level and hall wait for uni", async () => {
    rpc.mockResolvedValueOnce(refuse("fresher_badges_only_shs"));
    expect(await actions.saveBadges("L100", "Presec", "")).toEqual({ ok: false, message: "Level and hall unlock once you're at uni." });
  });
  it("says setup is closed when the switch is off", async () => {
    rpc.mockResolvedValueOnce(refuse("feature_paused"));
    expect(await actions.acceptGuidelines()).toEqual({ ok: false, message: "Setup isn't open yet. Try again later." });
  });
  it("explains that adding friends isn't open yet", async () => {
    rpc.mockResolvedValueOnce(refuse("not_verified_student"));
    expect(await actions.addFriend("00000000-0000-4000-8000-000000000001")).toEqual({
      ok: false,
      message: "Adding friends isn't open yet. You'll find them again later.",
    });
  });
});

describe("onboarding gate", () => {
  const state = (enabled: boolean, completed: boolean) => ({
    enabled,
    completed,
    adult: true,
    display_name: null,
    username: null,
    path: null,
    institution_id: null,
    level: null,
    shs_name: null,
    hall_name: null,
    guidelines: false,
    dm_policy: "requests",
    findable_by_name: false,
    suggest_to_schoolmates: true,
  });
  it("sends unfinished accounts to /setup while the switch is on", async () => {
    rpc.mockResolvedValueOnce({ data: state(true, false), error: null });
    await expect(OnboardingGate({ children: null })).rejects.toThrow("REDIRECT /setup");
  });
  it("lets everyone through while the switch is off", async () => {
    rpc.mockResolvedValueOnce({ data: state(false, false), error: null });
    await expect(OnboardingGate({ children: null })).resolves.toBeTruthy();
    expect(redirect).not.toHaveBeenCalled();
  });
  it("lets finished accounts through, and an unreadable answer counts as off", async () => {
    rpc.mockResolvedValueOnce({ data: state(true, true), error: null });
    await expect(OnboardingGate({ children: null })).resolves.toBeTruthy();
    rpc.mockResolvedValueOnce(refuse("boom"));
    await expect(OnboardingGate({ children: null })).resolves.toBeTruthy();
    expect(redirect).not.toHaveBeenCalled();
  });
});

describe("campus check actions", async () => {
  const campus = await import("@/features/onboarding/campus-actions");
  it("refuses impossible coordinates without calling the database", async () => {
    expect(await campus.submitCampusCheck(120, 0, 10)).toEqual({ ok: false, message: expect.stringContaining("location") });
    expect(rpc).not.toHaveBeenCalled();
  });
  it("sends rounded accuracy and passes the result through", async () => {
    rpc.mockResolvedValueOnce({ data: "pending", error: null });
    expect(await campus.submitCampusCheck(5.556, -0.196, 12.7)).toEqual({ ok: true, status: "pending" });
    expect(rpc).toHaveBeenCalledWith("submit_campus_check", { p_lat: 5.556, p_lng: -0.196, p_accuracy_m: 13 });
  });
  it("explains a fuzzy location", async () => {
    rpc.mockResolvedValueOnce(refuse("accuracy_low"));
    expect(await campus.submitCampusCheck(5.556, -0.196, 300)).toEqual({ ok: false, message: expect.stringContaining("precise") });
  });
  it("asks reviewers for a reason when rejecting", async () => {
    rpc.mockResolvedValueOnce(refuse("reason_required"));
    const form = new FormData();
    form.set("id", "00000000-0000-4000-8000-000000000001");
    form.set("decision", "reject");
    expect(await campus.decideCampusCheck({ status: "idle" }, form)).toEqual({
      status: "error",
      message: "Write a short reason the student will see.",
    });
  });
  it("checks the campus area numbers before saving", async () => {
    const form = new FormData();
    form.set("institutionId", "00000000-0000-4000-8000-000000000001");
    form.set("lat", "5.556");
    form.set("lng", "-0.196");
    form.set("radius", "20");
    expect((await campus.setCampusArea({ status: "idle" }, form)).status).toBe("error");
    expect(rpc).not.toHaveBeenCalled();
  });
});
