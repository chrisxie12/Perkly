"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { hasSupabaseEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export type StepResult = { ok: true; value?: string } | { ok: false; message: string };

const MESSAGES: Record<string, string> = {
  feature_paused: "Setup isn't open yet. Try again later.",
  not_signed_in: "Your session ended. Sign in again.",
  under_18: "under_18",
  birthday_invalid: "Check your birthday: that date doesn't look right.",
  adult_not_confirmed: "Start again from your birthday.",
  name_invalid: "Use a name between 2 and 60 characters.",
  username_invalid: "Usernames are 3 to 24 letters, numbers, dots or underscores.",
  username_taken: "That one's taken. Try another.",
  institution_invalid: "Pick your school from the list.",
  path_invalid: "Pick one of the two options.",
  path_missing: "Go back and say where you're at first.",
  level_invalid: "Pick a level from L100 to L400.",
  badge_invalid: "Keep each badge between 2 and 80 characters.",
  fresher_badges_only_shs: "Level and hall unlock once you're at uni.",
  privacy_invalid: "Pick who can message you.",
  guidelines_missing: "Accept the house rules first.",
  username_missing: "Go back and pick a username.",
  rate_limited: "Too many tries. Wait a little and try again.",
};

function fail(error: { message: string } | null): StepResult {
  const key = Object.keys(MESSAGES).find((k) => error?.message.includes(k));
  return { ok: false, message: key ? MESSAGES[key] : "That didn't save. Check your connection and try again." };
}

async function rpc(name: string, args?: Record<string, unknown>): Promise<StepResult> {
  if (!hasSupabaseEnv()) return { ok: false, message: "Setup isn't available here." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(name, args);
  if (error) return fail(error);
  return { ok: true, value: typeof data === "string" ? data : undefined };
}

export async function confirmAdult(birthday: string): Promise<StepResult> {
  const parsed = z.iso.date().safeParse(birthday);
  if (!parsed.success) return { ok: false, message: MESSAGES.birthday_invalid };
  return rpc("confirm_adult", { p_birthday: parsed.data });
}

export async function checkUsername(username: string): Promise<boolean> {
  if (!hasSupabaseEnv() || username.length > 40) return false;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("username_available", { p_username: username });
  return !error && data === true;
}

export async function saveIdentity(displayName: string, username: string): Promise<StepResult> {
  return rpc("save_social_identity", { p_display_name: displayName.slice(0, 80), p_username: username.slice(0, 40) });
}

export async function savePath(path: "university" | "shs_graduate", institutionId: string | null): Promise<StepResult> {
  const id = path === "university" ? z.uuid().safeParse(institutionId) : null;
  if (path === "university" && !id?.success) return { ok: false, message: MESSAGES.institution_invalid };
  return rpc("save_social_path", { p_path: path, p_institution_id: id?.success ? id.data : null });
}

export async function saveBadges(level: string | null, shs: string, hall: string): Promise<StepResult> {
  return rpc("save_social_badges", { p_level: level, p_shs_name: shs.slice(0, 100), p_hall_name: hall.slice(0, 100) });
}

export async function acceptGuidelines(): Promise<StepResult> {
  return rpc("accept_guidelines");
}

export async function savePrivacy(
  dmPolicy: "requests" | "following" | "friends",
  findable: boolean,
  suggest: boolean,
): Promise<StepResult> {
  return rpc("save_social_privacy", { p_dm_policy: dmPolicy, p_findable_by_name: findable, p_suggest_to_schoolmates: suggest });
}

export type Person = {
  user_id: string;
  display_name: string | null;
  username: string | null;
  match: string;
  level: string | null;
  path: string | null;
};

export async function loadPeople(): Promise<Person[]> {
  if (!hasSupabaseEnv()) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("people_like_me", { p_limit: 12 });
  return error || !Array.isArray(data) ? [] : (data as Person[]);
}

/** Uses the existing friend request; it needs a verified school, so Freshers get a clear message. */
export async function addFriend(userId: string): Promise<StepResult> {
  const id = z.uuid().safeParse(userId);
  if (!id.success || !hasSupabaseEnv()) return { ok: false, message: "Try again." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("send_friend_request", { p_user_id: id.data });
  if (!error) return { ok: true };
  if (/verif|student/.test(error.message)) return { ok: false, message: "Adding friends isn't open yet. You'll find them again later." };
  return fail(error);
}

export async function completeOnboarding(): Promise<StepResult> {
  const result = await rpc("complete_onboarding");
  if (result.ok) revalidatePath("/student", "layout");
  return result;
}
