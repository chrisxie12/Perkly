"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { hasSupabaseEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/features/auth/types";

/** Support at aal2: remove the reported post or comment, or dismiss the report. The database checks and logs it. */
export async function handlePostReport(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = z
    .object({ id: z.uuid(), remove: z.enum(["1", "0"]) })
    .safeParse({ id: formData.get("id"), remove: formData.get("remove") });
  if (!parsed.success) return { status: "error", message: "Reload the page and try again." };
  if (!hasSupabaseEnv()) return { status: "error", message: "This isn't available in this environment yet." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_handle_social_post_report", {
    p_report_id: parsed.data.id,
    p_remove: parsed.data.remove === "1",
  });
  if (error)
    return {
      status: "error",
      message: error.message.includes("forbidden")
        ? "Sign in with two-step verification to handle reports."
        : "That didn't save. Try again.",
    };
  revalidatePath("/admin/post-reports");
  return { status: "success", message: parsed.data.remove === "1" ? "Removed." : "Dismissed." };
}
