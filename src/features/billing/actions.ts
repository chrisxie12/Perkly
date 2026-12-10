"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getSiteUrl, hasSupabaseEnv } from "@/lib/env";
import { getServerEnv } from "@/lib/env.server";
import { initializeTransaction } from "@/lib/payments/paystack";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/features/auth/types";
import { deliverNotificationsSoon } from "@/lib/notifications/dispatch";

export type PayState = { status: "idle" | "error"; message?: string };

const MESSAGES: Record<string, string> = {
  billing_off: "Perqly is free for now. There's nothing to pay.",
  forbidden: "Only the owner or a manager can pay for this business.",
  merchant_not_approved: "Your business needs to be approved before you can pay.",
  rate_limited: "Too many attempts. Wait a few minutes and try again.",
};

/** Starts a monthly payment and sends the owner or manager to Paystack's checkout. */
export async function startMerchantPayment(_prev: PayState, formData: FormData): Promise<PayState> {
  const merchantId = z.uuid().safeParse(formData.get("merchantId"));
  if (!merchantId.success) return { status: "error", message: "Something went wrong. Refresh and try again." };
  const env = getServerEnv();
  if (!hasSupabaseEnv() || !env.PAYSTACK_SECRET_KEY) {
    return { status: "error", message: "Online payment isn't set up yet. Contact Perqly to pay another way." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_merchant_payment", { p_merchant_id: merchantId.data });
  if (error) return { status: "error", message: MESSAGES[error.message] ?? "Couldn't start the payment. Try again." };
  const row = z.object({ reference: z.string(), amount_pesewas: z.number().int().positive(), email: z.email() }).safeParse(data?.[0]);
  if (!row.success) return { status: "error", message: "Your account needs an email address to pay online." };

  let url: string;
  try {
    const tx = await initializeTransaction(env.PAYSTACK_SECRET_KEY, {
      email: row.data.email,
      amountPesewas: row.data.amount_pesewas,
      reference: row.data.reference,
      callbackUrl: `${getSiteUrl().replace(/\/$/, "")}/merchant/billing/return`,
      merchantId: merchantId.data,
    });
    url = tx.authorization_url;
  } catch {
    return { status: "error", message: "Paystack didn't respond. Check your connection and try again." };
  }
  redirect(url);
}

// Admin ---------------------------------------------------------------------------

const ADMIN_MESSAGES: Record<string, string> = {
  forbidden: "Only super admins change billing. Make sure you signed in with two-factor.",
  billing_fee_required: "Set a monthly fee before switching billing on.",
  use_pause_or_resume: "Billing is switched on and off with Pause billing and Resume billing, not here.",
  pause_open: "Billing is already paused. Extend cover and close the pause first.",
  payments_pending: "A payment is still waiting for Paystack. Wait until it's confirmed, failed or abandoned, then pause.",
  billing_already_off: "Billing is already off.",
  billing_already_on: "Billing is already on.",
  pause_closed: "This pause is already closed.",
  pause_not_found: "That pause wasn't found. Reload the page.",
  billing_settings_invalid: "Check the numbers: fee up to GH₵100,000, free days 0–365, grace days 0–60.",
  payment_invalid: "Enter 1 to 12 months and an amount above zero.",
};

const billingSettingsSchema = z.object({
  feeGhs: z.coerce.number().min(0).max(100000),
  trialDays: z.coerce.number().int().min(0).max(365),
  graceDays: z.coerce.number().int().min(0).max(60),
});

export async function saveBillingSettings(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = billingSettingsSchema.safeParse({
    feeGhs: formData.get("feeGhs"),
    trialDays: formData.get("trialDays"),
    graceDays: formData.get("graceDays"),
  });
  if (!parsed.success) return { status: "error", message: ADMIN_MESSAGES.billing_settings_invalid };
  if (!hasSupabaseEnv()) return { status: "error", message: "This isn't available in this environment yet." };
  const supabase = await createClient();
  // Fee, free days and grace days only: billing is switched on and off by pause and resume.
  const { data: current } = await supabase.rpc("admin_get_billing_settings");
  const enabled = Boolean((current as { enabled?: boolean } | null)?.enabled);
  const { error } = await supabase.rpc("admin_set_billing", {
    p_enabled: enabled,
    p_fee_ghs: parsed.data.feeGhs,
    p_trial_days: parsed.data.trialDays,
    p_grace_days: parsed.data.graceDays,
  });
  if (error) return { status: "error", message: ADMIN_MESSAGES[error.message] ?? "Couldn't save. Try again." };
  revalidatePath("/admin/settings");
  return { status: "success", message: "Saved." };
}

const manualPaymentSchema = z.object({
  merchantId: z.uuid(),
  months: z.coerce.number().int().min(1).max(12),
  amountGhs: z.coerce.number().positive().max(100000),
  note: z.string().trim().max(300).optional(),
});

export async function recordManualPayment(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = manualPaymentSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { status: "error", message: ADMIN_MESSAGES.payment_invalid };
  if (!hasSupabaseEnv()) return { status: "error", message: "This isn't available in this environment yet." };
  const supabase = await createClient();
  deliverNotificationsSoon();
  const { error } = await supabase.rpc("admin_record_manual_payment", {
    p_merchant_id: parsed.data.merchantId,
    p_months: parsed.data.months,
    p_amount_ghs: parsed.data.amountGhs,
    p_note: parsed.data.note ?? "",
  });
  if (error) return { status: "error", message: ADMIN_MESSAGES[error.message] ?? "Couldn't record the payment. Try again." };
  revalidatePath(`/admin/merchants/${parsed.data.merchantId}`);
  return { status: "success", message: "Payment recorded. The business has been told." };
}

// Pause, extend, resume ------------------------------------------------------------
// Each runs one database function that checks the caller (super admin with two-factor),
// writes its records and audits itself. The app only reports what happened.

async function runBillingStep(fn: "admin_pause_billing" | "admin_resume_billing" | "admin_extend_cover", args?: { p_pause_id: string }) {
  if (!hasSupabaseEnv()) return { error: "This isn't available in this environment yet." };
  const supabase = await createClient();
  const { data, error } = args ? await supabase.rpc(fn, args) : await supabase.rpc(fn);
  if (error) return { error: ADMIN_MESSAGES[error.message] ?? "That didn't work. Nothing was changed. Try again." };
  revalidatePath("/admin/settings");
  return { data };
}

/** Switch billing off and snapshot every business's cover (the start of the pause). */
export async function pauseBilling(): Promise<FormState> {
  const r = await runBillingStep("admin_pause_billing");
  if ("error" in r) return { status: "error", message: r.error };
  return { status: "success", message: "Billing is paused. Nothing is charged until cover is extended and billing resumes." };
}

/** Give eligible businesses back the cover they had at the pause, and close the pause. */
export async function extendCover(_prev: FormState, formData: FormData): Promise<FormState> {
  const pauseId = z.string().uuid().safeParse(formData.get("pauseId"));
  if (!pauseId.success) return { status: "error", message: ADMIN_MESSAGES.pause_not_found };
  const r = await runBillingStep("admin_extend_cover", { p_pause_id: pauseId.data });
  if ("error" in r) return { status: "error", message: r.error };
  const n = Number(r.data ?? 0);
  return { status: "success", message: `Cover extended for ${n} ${n === 1 ? "business" : "businesses"}. The pause is closed.` };
}

/** Switch billing on again (or for the first time). Refused while a pause is open. */
export async function resumeBilling(): Promise<FormState> {
  const r = await runBillingStep("admin_resume_billing");
  if ("error" in r) return { status: "error", message: r.error };
  return { status: "success", message: "Billing is on." };
}
