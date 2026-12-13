import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AreaShell } from "@/components/layout/area-shell";
import { getFeatureSwitches } from "@/features/platform/switches";
import { getMyOnboarding } from "@/features/onboarding/state";
import { ComposeForm } from "@/features/feed/components/compose-form";

export const metadata: Metadata = { title: "New post", robots: { index: false } };

export default async function NewPostPage() {
  const [switches, onboarding] = await Promise.all([getFeatureSwitches(), getMyOnboarding()]);
  if (!switches.socialFeed || !onboarding?.completed) redirect("/student");
  return (
    <AreaShell area="student" immersive>
      <ComposeForm firstName={onboarding.display_name?.split(" ")[0] ?? null} canCampus={onboarding.path === "university"} />
    </AreaShell>
  );
}
