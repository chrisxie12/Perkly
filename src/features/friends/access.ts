import "server-only";
import { cache } from "react";
import { getFeatureSwitches } from "@/features/platform/switches";
import { getMyOnboarding } from "@/features/onboarding/state";
import { getMyStudentStatus } from "@/features/students/queries";
import { verificationView } from "@/features/students/status";

/**
 * Can this person use Friends (find people, requests, friend chats)? While Friends is switched
 * on: students who finished the social setup, or who were verified for Deals. The database
 * checks the same thing (private.is_friend_member).
 */
export const getFriendsAccess = cache(async (): Promise<boolean> => {
  const [switches, onboarding, status] = await Promise.all([getFeatureSwitches(), getMyOnboarding(), getMyStudentStatus()]);
  if (!switches.friends) return false;
  const member = Boolean(onboarding?.enabled && onboarding.completed);
  return member || verificationView(status) === "verified";
});
