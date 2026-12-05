import Link from "next/link";
import { Lock, ShieldAlert } from "lucide-react";
import { Logo } from "@/components/shared/logo";
import { PageSkeleton } from "@/components/layout/page-skeleton";
import { Button } from "@/components/ui/button";
import { SignOutButton } from "./sign-out-button";

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <main className="pt-safe pb-safe flex min-h-dvh flex-col items-center justify-center bg-paper px-6 text-center">
      <Logo />
      {children}
    </main>
  );
}

/**
 * Shown while the server checks the session on a fresh load. It looks like the app's own
 * frame (a top bar and a page of grey shapes) rather than a separate splash screen, so
 * opening Perqly feels like the app appearing, not a gate.
 */
export function AreaLoading() {
  return (
    <div className="flex min-h-dvh flex-col bg-paper">
      <div className="pt-safe">
        <div className="flex h-16 items-center px-4 md:px-5">
          <Logo />
        </div>
      </div>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-6 sm:px-5 md:pt-12">
        <PageSkeleton />
      </main>
    </div>
  );
}

export function NoAccess({ areaLabel }: { areaLabel: string }) {
  return (
    <Frame>
      <div className="mt-10 grid size-16 place-items-center rounded-2xl bg-blue-50 text-blue-600">
        <Lock className="size-8" aria-hidden />
      </div>
      <h1 className="mt-6 font-display text-display-md font-extrabold">You don&apos;t have access to this area.</h1>
      <p className="mt-3 max-w-sm text-lg text-ink-600">
        The {areaLabel.toLowerCase()} area is only for accounts that have been given that role.
      </p>
      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <Button asChild>
          <Link href="/auth/continue">Go to my area</Link>
        </Button>
        <SignOutButton />
      </div>
    </Frame>
  );
}

export function AccountSuspended() {
  return (
    <Frame>
      <div className="mt-10 grid size-16 place-items-center rounded-2xl bg-orange-500 text-ink-900">
        <ShieldAlert className="size-8" aria-hidden />
      </div>
      <h1 className="mt-6 font-display text-display-md font-extrabold">Your account is suspended.</h1>
      <p className="mt-3 max-w-sm text-lg text-ink-600">
        You can&apos;t use Perqly while it&apos;s suspended. Contact Perqly support to find out why.
      </p>
      <div className="mt-8">
        <SignOutButton />
      </div>
    </Frame>
  );
}
