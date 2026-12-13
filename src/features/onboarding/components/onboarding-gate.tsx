import Link from "next/link";
import { redirect } from "next/navigation";
import { getMyOnboarding } from "../state";
import { getMyCampusCheck } from "../campus-queries";

/**
 * While social onboarding is switched on: sends anyone who hasn't finished setup to /setup first,
 * and reminds university students without a school badge to check in on campus.
 */
export async function OnboardingGate({ children }: { children: React.ReactNode }) {
  const state = await getMyOnboarding();
  if (state?.enabled && !state.completed) redirect("/setup");
  const nudge = state?.enabled && state.completed && state.path === "university" ? await getMyCampusCheck() : null;
  const showNudge = nudge !== null && !nudge.verified_until && nudge.status !== "pending";
  return (
    <>
      {showNudge && (
        <Link
          href="/setup?step=campus"
          className="block bg-[#2A0F55] px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-[#3B1574]"
        >
          Get your school badge: check in next time you&apos;re on campus
        </Link>
      )}
      {children}
    </>
  );
}
