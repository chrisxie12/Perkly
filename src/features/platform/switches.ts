import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { z } from "zod";
import { hasSupabaseEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export type FeatureSwitches = {
  friends: boolean;
  bookings: boolean;
  campus: boolean;
  /** Deals, Pass, redemption, merchant tools and student–business chat. */
  deals: boolean;
  /** Partner (SRC and institution) review. Perqly staff review either way. */
  partnerReview: boolean;
  /** The new social app's onboarding at /setup (part 1: profile, badges, rules, privacy, people). */
  socialOnboarding: boolean;
  /** Posts: the Home feed, New post, comments, likes and polls. */
  socialFeed: boolean;
};

/**
 * Everything off when unknown. A failed or malformed read hides Deals and partner review too:
 * the database refuses those actions while they are paused, so the app must not offer them.
 */
export const PILOT_DEFAULTS: FeatureSwitches = {
  friends: false,
  bookings: false,
  campus: false,
  deals: false,
  partnerReview: false,
  socialOnboarding: false,
  socialFeed: false,
};

const switchesSchema = z.object({
  friends: z.boolean(),
  bookings: z.boolean(),
  campus: z.boolean(),
  deals: z.boolean(),
  partner_review: z.boolean(),
  social_onboarding: z.boolean().optional(),
  social_feed: z.boolean().optional(),
});

/** Turns the database's answer into switches; anything unexpected reads as all off. */
export function parseFeatureSwitches(data: unknown): FeatureSwitches {
  const parsed = switchesSchema.safeParse(data);
  if (!parsed.success) return PILOT_DEFAULTS;
  const { partner_review, social_onboarding, social_feed, ...rest } = parsed.data;
  return { ...rest, partnerReview: partner_review, socialOnboarding: social_onboarding ?? false, socialFeed: social_feed ?? false };
}

/** Which optional features are switched on (super admins change these in Platform settings). */
export const getFeatureSwitches = cache(async (): Promise<FeatureSwitches> => {
  if (!hasSupabaseEnv()) return PILOT_DEFAULTS;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("feature_switches");
  if (error || !data) return PILOT_DEFAULTS;
  return parseFeatureSwitches(data);
});

/** For pages that exist only for Deals: answers "not found" while Deals are paused. */
export async function notFoundUnlessDeals() {
  if (!(await getFeatureSwitches()).deals) notFound();
}
