import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { getUserContext } from "@/lib/auth/session";
import { getVapidPublicKey } from "@/lib/notifications/vapid";
import { caveat, fraunces } from "@/lib/fonts/welcome";
import { getMyOnboarding, getSetupSchools } from "@/features/onboarding/state";
import { SetupFlow } from "@/features/onboarding/components/setup-flow";

export const metadata: Metadata = { title: "Set up your profile", robots: { index: false } };

async function Setup({ searchParams }: { searchParams: Promise<{ step?: string | string[] }> }) {
  // Kept so old links (like /setup?step=campus) still land somewhere sensible.
  await searchParams;
  const ctx = await getUserContext();
  if (!ctx) redirect("/login?next=/setup");
  const state = await getMyOnboarding();
  if (!state?.enabled) notFound();
  if (state.completed) redirect("/student");
  const schools = await getSetupSchools();
  return (
    <SetupFlow
      schools={schools}
      vapidPublicKey={getVapidPublicKey()}
      start={{
        adult: state.adult,
        displayName: state.display_name ?? "",
        username: state.username ?? "",
        path: state.path,
        institutionId: state.institution_id,
        level: state.level,
        shsName: state.shs_name ?? "",
        hallName: state.hall_name ?? "",
        guidelines: state.guidelines,
        dmPolicy: state.dm_policy,
        findable: state.findable_by_name,
        suggest: state.suggest_to_schoolmates,
      }}
    />
  );
}

export default function SetupPage({ searchParams }: PageProps<"/setup">) {
  return (
    <main className={`${fraunces.variable} ${caveat.variable} min-h-dvh bg-[#2A0F55] text-white`}>
      <Suspense>
        <Setup searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
