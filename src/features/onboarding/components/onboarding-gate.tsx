import { redirect } from "next/navigation";
import { getMyOnboarding } from "../state";

/** While social onboarding is switched on: sends anyone who hasn't finished setup to /setup first. */
export async function OnboardingGate({ children }: { children: React.ReactNode }) {
  const state = await getMyOnboarding();
  if (state?.enabled && !state.completed) redirect("/setup");
  return <>{children}</>;
}
