import "server-only";
import { hasSupabaseEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export type CampusCheckRow = {
  id: string;
  user_id: string;
  display_name: string | null;
  username: string | null;
  school: string;
  checked_at: string;
  accuracy_m: number | null;
  outside_attempts: number;
  past_rejections: number;
};
export type CampusAreaRow = {
  institution_id: string;
  name: string;
  short_name: string;
  center_lat: number | null;
  center_lng: number | null;
  radius_m: number | null;
  updated_at: string | null;
};
export type MyCampusCheck = {
  has_area: boolean;
  status: "pending" | "approved" | "rejected" | null;
  reason: string | null;
  verified_until: string | null;
};

export async function listCampusChecks(): Promise<CampusCheckRow[] | null> {
  if (!hasSupabaseEnv()) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_campus_checks");
  return error ? null : ((data ?? []) as CampusCheckRow[]);
}

export async function listCampusAreas(): Promise<CampusAreaRow[] | null> {
  if (!hasSupabaseEnv()) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_campus_areas");
  return error ? null : ((data ?? []) as CampusAreaRow[]);
}

export async function getMyCampusCheck(): Promise<MyCampusCheck | null> {
  if (!hasSupabaseEnv()) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_campus_check");
  return error || !data ? null : (data as MyCampusCheck);
}
