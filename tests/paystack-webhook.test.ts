import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// Deactivation PR, gate 5 (the app side). The real webhook handler with correctly signed
// bodies: Paystack's verify call and the database client are mocked here; what the
// database does with a repeated or late confirmation is proven in 055_billing_pause_test.

vi.mock("server-only", () => ({}));
const KEY = "sk_test_" + "c".repeat(40);
const REF = "PQ-0123456789abcdef0123456789abcdef";
vi.mock("@/lib/env.server", () => ({ getServerEnv: () => ({ PAYSTACK_SECRET_KEY: KEY, SUPABASE_SECRET_KEY: "sb_secret_test" }) }));
vi.mock("@/lib/notifications/dispatch", () => ({ dispatchNotifications: async () => 0 }));

// A stand-in for confirm_merchant_payment: records each reference once, as the database does.
const recorded = new Set<string>();
const rpc = vi.fn(async (fn: string, args: { p_reference: string }) => {
  if (fn !== "confirm_merchant_payment") return { data: null, error: null };
  if (recorded.has(args.p_reference)) return { data: "already_confirmed", error: null };
  recorded.add(args.p_reference);
  return { data: "confirmed", error: null };
});
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc }) }));

const { POST } = await import("@/app/api/paystack/webhook/route");

function delivery(body: string, signature?: string) {
  const sig = signature ?? createHmac("sha512", KEY).update(body).digest("hex");
  return new NextRequest("https://perqly.online/api/paystack/webhook", {
    method: "POST",
    body,
    headers: { "x-paystack-signature": sig, "content-type": "application/json" },
  });
}

beforeEach(() => {
  recorded.clear();
  rpc.mockClear();
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            status: true,
            data: { status: "success", reference: REF, amount: 5000, currency: "GHS", id: 77, channel: "card" },
          }),
          { status: 200 },
        ),
    ),
  );
});
afterEach(() => vi.unstubAllGlobals());

const success = JSON.stringify({ event: "charge.success", data: { reference: REF } });

describe("Paystack webhook", () => {
  it("two identical charge.success deliveries confirm twice and record one payment", async () => {
    expect((await POST(delivery(success))).status).toBe(200);
    expect((await POST(delivery(success))).status).toBe(200);
    const confirms = rpc.mock.calls.filter(([fn]) => fn === "confirm_merchant_payment");
    expect(confirms).toHaveLength(2);
    expect(recorded.size).toBe(1);
  });

  it("accepts a delivery that arrives after billing was paused (the handler has no billing switch)", async () => {
    // Billing being paused lives in the database; confirm_merchant_payment still records the
    // payment once (055 proves billing stays off). The handler just passes it on.
    expect((await POST(delivery(success))).status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("confirm_merchant_payment", expect.objectContaining({ p_reference: REF, p_amount_pesewas: 5000 }));
  });

  it("refuses a bad signature without calling Paystack or the database", async () => {
    const res = await POST(delivery(success, "0".repeat(128)));
    expect(res.status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("ignores events that aren't Perqly payments", async () => {
    const other = JSON.stringify({ event: "charge.success", data: { reference: "T-OTHER-123456" } });
    expect((await POST(delivery(other))).status).toBe(200);
    expect(rpc).not.toHaveBeenCalled();
  });
});
