import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { getUserContext } from "@/lib/auth/session";
import { getVapidPublicKey } from "@/lib/notifications/vapid";
import { caveat, fraunces } from "@/lib/fonts/welcome";
import { getMyOnboarding, getSetupSchools } from "@/features/onboarding/state";
import { getMyCampusCheck } from "@/features/onboarding/campus-queries";
import { SetupFlow } from "@/features/onboarding/components/setup-flow";

export const metadata: Metadata = { title: "Set up your profile", robots: { index: false } };

async function Setup({ searchParams }: { searchParams: Promise<{ step?: string | string[] }> }) {
  const { step } = await searchParams;
  const campusOnly = step === "campus";
  const ctx = await getUserContext();
  if (!ctx) redirect("/login?next=/setup");
  const state = await getMyOnboarding();
  if (!state?.enabled) notFound();
  if (state.completed && !campusOnly) redirect("/student");
  const [schools, check] = await Promise.all([getSetupSchools(), getMyCampusCheck()]);
  return (
    <SetupFlow
      schools={schools}
      campusOnly={state.completed && campusOnly}
      vapidPublicKey={getVapidPublicKey()}
      campus={{
        hasArea: check?.has_area ?? false,
        status: check?.status ?? null,
        reason: check?.reason ?? null,
        verified: !!check?.verified_until,
      }}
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
