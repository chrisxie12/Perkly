import "server-only";
import { cache } from "react";
import { z } from "zod";
import { hasSupabaseEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

const onboardingSchema = z.object({
  enabled: z.boolean(),
  completed: z.boolean(),
  adult: z.boolean(),
  display_name: z.string().nullable(),
  username: z.string().nullable(),
  path: z.enum(["university", "shs_graduate"]).nullable(),
  institution_id: z.string().nullable(),
  level: z.enum(["L100", "L200", "L300", "L400"]).nullable(),
  shs_name: z.string().nullable(),
  hall_name: z.string().nullable(),
  guidelines: z.boolean(),
  dm_policy: z.enum(["requests", "following", "friends"]),
  findable_by_name: z.boolean(),
  suggest_to_schoolmates: z.boolean(),
});
export type Onboarding = z.infer<typeof onboardingSchema>;

/** Where the signed-in person is in the social setup. Null when signed out or unreadable (treated as off). */
export const getMyOnboarding = cache(async (): Promise<Onboarding | null> => {
  if (!hasSupabaseEnv()) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_onboarding");
  if (error || !data) return null;
  const parsed = onboardingSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
});

/** Schools you can pick in setup: pilot and active ones. */
export const getSetupSchools = cache(async (): Promise<{ id: string; name: string; short_name: string }[]> => {
  if (!hasSupabaseEnv()) return [];
  const supabase = await createClient();
  const { data } = await supabase.from("institutions").select("id, name, short_name").in("status", ["pilot", "active"]).order("name");
  return data ?? [];
});
