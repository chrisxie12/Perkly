import { beforeEach, describe, expect, it, vi } from "vitest";

// Deactivation PR, gate 7b (server actions). When the database refuses with feature_paused,
// or with one of the billing pause errors, each action file shows a plain message. No
// business rule moves into the app: the refusal itself comes from the database.

vi.mock("server-only", () => ({}));
const rpc = vi.fn();
vi.mock("@/lib/env", () => ({ hasSupabaseEnv: () => true }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
const redirect = vi.fn((url: string) => {
  throw new Error(`REDIRECT ${url}`);
});
vi.mock("next/navigation", () => ({ redirect: (url: string) => redirect(url), notFound: () => undefined }));
vi.mock("@/lib/notifications/dispatch", () => ({ deliverNotificationsSoon: () => undefined, dispatchNotifications: async () => 0 }));

const { DEALS_PAUSED_MESSAGE, BOOKINGS_PAUSED_MESSAGE } = await import("@/features/platform/paused");
const { merchantErrorMessage } = await import("@/features/merchants/schemas");
const { offerErrorMessage } = await import("@/features/offers/schemas");
const { redemptionErrorMessage } = await import("@/features/redemptions/schemas");
const { disputeErrorMessage } = await import("@/features/disputes/schemas");
const { bookingErrorMessage } = await import("@/features/bookings/schemas");
const { sendRoomMessage, reactInRoom } = await import("@/features/chat/room/actions");
const { submitReview } = await import("@/features/reviews/actions");
const { savePassPhoto } = await import("@/features/pass-photo/actions");
const { startConversation } = await import("@/features/chat/actions");
const { pauseBilling, extendCover, resumeBilling, saveBillingSettings } = await import("@/features/billing/actions");

const paused = { data: null, error: { message: "feature_paused" } };
const ID = "00000000-0000-4000-8000-0000000000aa";
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

beforeEach(() => {
  rpc.mockReset();
  redirect.mockClear();
});

describe("feature_paused becomes a plain message in every action file", () => {
  it("merchants", () => expect(merchantErrorMessage("feature_paused")).toBe(DEALS_PAUSED_MESSAGE));
  it("offers and catalogue", () => expect(offerErrorMessage("feature_paused")).toBe(DEALS_PAUSED_MESSAGE));
  it("redemptions and QR codes", () => expect(redemptionErrorMessage("feature_paused")).toBe(DEALS_PAUSED_MESSAGE));
  it("problem reports", () => expect(disputeErrorMessage("P0001: feature_paused")).toBe(DEALS_PAUSED_MESSAGE));
  it("bookings", () => expect(bookingErrorMessage("feature_paused")).toBe(BOOKINGS_PAUSED_MESSAGE));

  it("business chat: sending and reacting", async () => {
    rpc.mockResolvedValue(paused);
    expect(await sendRoomMessage("shop", ID, "Hello", null, null)).toEqual({ ok: false, error: DEALS_PAUSED_MESSAGE });
    expect(await reactInRoom("shop", ID, "👍")).toEqual({ ok: false, error: DEALS_PAUSED_MESSAGE });
    expect(rpc).toHaveBeenCalledWith("send_message", expect.anything());
  });

  it("business chat: starting a conversation sends the student back with the reason", async () => {
    rpc.mockResolvedValue(paused);
    await expect(startConversation(form({ merchantId: ID, back: "/student" }))).rejects.toThrow("REDIRECT /student?chat=paused");
  });

  it("ratings", async () => {
    rpc.mockResolvedValue(paused);
    const state = await submitReview({ status: "idle" }, form({ merchantId: ID, rating: "4", back: "/student" }));
    expect(state).toEqual({ status: "error", message: DEALS_PAUSED_MESSAGE });
  });

  it("Pass photo", async () => {
    rpc.mockResolvedValue(paused);
    expect(await savePassPhoto(`${ID}/pass.webp`)).toEqual({ ok: false, message: DEALS_PAUSED_MESSAGE });
  });

  it("friend chat is not affected by the Deals messages", async () => {
    rpc.mockResolvedValue({ data: ID, error: null });
    expect((await sendRoomMessage("friend", ID, "Hey", null, null)).ok).toBe(true);
    expect(rpc).toHaveBeenCalledWith("send_friend_message", expect.anything());
  });
});

describe("billing pause, extend and resume", () => {
  it("pausing reports the database's refusals plainly", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "payments_pending" } });
    expect((await pauseBilling()).message).toMatch(/waiting for Paystack/);
    rpc.mockResolvedValue({ data: null, error: { message: "pause_open" } });
    expect((await pauseBilling()).message).toMatch(/already paused/);
    rpc.mockResolvedValue({ data: null, error: { message: "forbidden" } });
    expect((await pauseBilling()).message).toMatch(/Only super admins/);
  });
  it("pausing calls admin_pause_billing only", async () => {
    rpc.mockResolvedValue({ data: ID, error: null });
    expect((await pauseBilling()).status).toBe("success");
    expect(rpc).toHaveBeenCalledWith("admin_pause_billing");
  });
  it("extending passes the pause and reports how many businesses were extended", async () => {
    rpc.mockResolvedValue({ data: 2, error: null });
    const state = await extendCover({ status: "idle" }, form({ pauseId: ID }));
    expect(rpc).toHaveBeenCalledWith("admin_extend_cover", { p_pause_id: ID });
    expect(state).toEqual({ status: "success", message: "Cover extended for 2 businesses. The pause is closed." });
    rpc.mockResolvedValue({ data: null, error: { message: "pause_closed" } });
    expect((await extendCover({ status: "idle" }, form({ pauseId: ID }))).message).toMatch(/already closed/);
    expect((await extendCover({ status: "idle" }, form({ pauseId: "nope" }))).status).toBe("error");
  });
  it("resuming is refused while a pause is open", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "pause_open" } });
    expect((await resumeBilling()).message).toMatch(/Extend cover and close the pause first/);
  });
  it("the settings form never switches billing on or off", async () => {
    rpc.mockImplementation(async (fn: string) =>
      fn === "admin_get_billing_settings" ? { data: { enabled: true }, error: null } : { data: null, error: null },
    );
    await saveBillingSettings({ status: "idle" }, form({ feeGhs: "60", trialDays: "30", graceDays: "7", enabled: "off" }));
    expect(rpc).toHaveBeenCalledWith("admin_set_billing", expect.objectContaining({ p_enabled: true, p_fee_ghs: 60 }));
  });
  it("and explains the refusal if billing changed in between", async () => {
    rpc.mockImplementation(async (fn: string) =>
      fn === "admin_get_billing_settings"
        ? { data: { enabled: false }, error: null }
        : { data: null, error: { message: "use_pause_or_resume" } },
    );
    const state = await saveBillingSettings({ status: "idle" }, form({ feeGhs: "60", trialDays: "30", graceDays: "7" }));
    expect(state.message).toMatch(/Pause billing and Resume billing/);
  });
});
