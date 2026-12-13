"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { hasSupabaseEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/features/auth/types";

export type CampusResult = { ok: true; status: "pending" | "outside" | "already_verified" } | { ok: false; message: string };

const CHECK_MESSAGES: Record<string, string> = {
  feature_paused: "Campus checks aren't open yet.",
  accuracy_low: "Your location isn't precise enough. Step outside or turn on precise location, then try again.",
  location_invalid: "We couldn't read your location. Try again.",
  school_missing: "Pick your school first.",
  campus_area_missing: "Your school's campus area isn't set up yet. We'll let you know when you can check in.",
  rate_limited: "Too many tries today. Try again tomorrow.",
};

/** Sends the phone's location once. The database decides inside or outside and keeps no coordinates. */
export async function submitCampusCheck(lat: number, lng: number, accuracy: number): Promise<CampusResult> {
  const parsed = z
    .object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracy: z.number().min(0).max(100000) })
    .safeParse({ lat, lng, accuracy });
  if (!parsed.success) return { ok: false, message: CHECK_MESSAGES.location_invalid };
  if (!hasSupabaseEnv()) return { ok: false, message: "Campus checks aren't available here." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("submit_campus_check", {
    p_lat: parsed.data.lat,
    p_lng: parsed.data.lng,
    p_accuracy_m: Math.round(parsed.data.accuracy),
  });
  if (error) {
    const key = Object.keys(CHECK_MESSAGES).find((k) => error.message.includes(k));
    return { ok: false, message: key ? CHECK_MESSAGES[key] : "That didn't go through. Check your connection and try again." };
  }
  if (data === "pending" || data === "outside" || data === "already_verified") return { ok: true, status: data };
  return { ok: false, message: "That didn't go through. Try again." };
}

const DECIDE_MESSAGES: Record<string, string> = {
  forbidden: "Only Perqly reviewers and admins with two-step verification can do that.",
  reason_required: "Write a short reason the student will see.",
  check_decided: "Someone already decided this check.",
  cannot_review_own: "You can't review your own check.",
  check_not_found: "That check is gone. Reload the page.",
};

export async function decideCampusCheck(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = z
    .object({ id: z.uuid(), decision: z.enum(["approve", "reject"]), reason: z.string().max(300).optional() })
    .safeParse({ id: formData.get("id"), decision: formData.get("decision"), reason: formData.get("reason") ?? undefined });
  if (!parsed.success) return { status: "error", message: "Reload the page and try again." };
  if (!hasSupabaseEnv()) return { status: "error", message: "This isn't available here." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_decide_campus_check", {
    p_check_id: parsed.data.id,
    p_approve: parsed.data.decision === "approve",
    p_reason: parsed.data.reason ?? null,
  });
  if (error) {
    const key = Object.keys(DECIDE_MESSAGES).find((k) => error.message.includes(k));
    return { status: "error", message: key ? DECIDE_MESSAGES[key] : "That didn't save. Try again." };
  }
  revalidatePath("/admin/campus-checks");
  return {
    status: "success",
    message: parsed.data.decision === "approve" ? "Approved. The student has been told." : "Rejected. The student sees your reason.",
  };
}

export async function setCampusArea(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = z
    .object({
      institutionId: z.uuid(),
      lat: z.coerce.number().min(-90).max(90),
      lng: z.coerce.number().min(-180).max(180),
      radius: z.coerce.number().int().min(100).max(5000),
    })
    .safeParse({
      institutionId: formData.get("institutionId"),
      lat: formData.get("lat"),
      lng: formData.get("lng"),
      radius: formData.get("radius"),
    });
  if (!parsed.success) return { status: "error", message: "Check the numbers: latitude, longitude, and a radius of 100 to 5,000 metres." };
  if (!hasSupabaseEnv()) return { status: "error", message: "This isn't available here." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_campus_area", {
    p_institution_id: parsed.data.institutionId,
    p_lat: parsed.data.lat,
    p_lng: parsed.data.lng,
    p_radius_m: parsed.data.radius,
  });
  if (error)
    return {
      status: "error",
      message: error.message.includes("forbidden")
        ? "Only Perqly admins with two-step verification can do that."
        : "That didn't save. Try again.",
    };
  revalidatePath("/admin/campus-areas");
  return { status: "success", message: "Campus area saved." };
}
