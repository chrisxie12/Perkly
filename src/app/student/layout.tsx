import { Suspense } from "react";
import { AreaGuard } from "@/components/auth/area-guard";
import { AreaLoading } from "@/components/auth/area-states";
import { AreaFrame } from "@/components/layout/area-shell";
import { OnboardingGate } from "@/features/onboarding/components/onboarding-gate";
import { fraunces } from "@/lib/fonts/welcome";

export default function StudentLayout({ children }: LayoutProps<"/student">) {
  return (
    <Suspense fallback={<AreaLoading />}>
      <AreaGuard area="student">
        <OnboardingGate>
          <div className={fraunces.variable}>
            <AreaFrame area="student">{children}</AreaFrame>
          </div>
        </OnboardingGate>
      </AreaGuard>
    </Suspense>
  );
}
