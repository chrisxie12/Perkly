"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { OAuthButton } from "./google-button";
import { SignInForm } from "./sign-in-form";
import { WelcomeCarousel } from "./welcome-carousel";

/** The sign-in screen: the welcome carousel, Google and Apple, and email codes tucked underneath. */
export function LoginWelcome() {
  const params = useSearchParams();
  const next = params.get("next") || null;
  const failed = params.get("google");
  const emailFirst = params.get("link") === "expired";

  return (
    <div className="flex w-full max-w-[430px] flex-col items-center pt-8 pb-8">
      <WelcomeCarousel />
      <div className="mt-4 w-full space-y-2.5 px-5">
        <OAuthButton provider="google" next={next} look="dark" />
        <OAuthButton provider="apple" next={next} look="glass" />
        {failed && (
          <p role="alert" className="rounded-xl bg-white/10 px-4 py-3 text-sm font-medium text-orange-200">
            {failed === "cancelled"
              ? "Sign-in was cancelled. Try again, or use your email."
              : "Sign-in didn't finish. Try again in the same browser, or use your email."}
          </p>
        )}
        <p className="px-2 pt-1 text-center text-xs leading-relaxed text-[#D6C3FF]">
          Continuing creates your account if you&apos;re new, and means you agree to the{" "}
          <Link href="/terms" className="font-semibold text-white underline underline-offset-2">
            terms
          </Link>{" "}
          and{" "}
          <Link href="/privacy" className="font-semibold text-white underline underline-offset-2">
            privacy notice
          </Link>
          .
        </p>
        <details open={emailFirst} className="group rounded-2xl">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-center rounded-full text-sm font-semibold text-white underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-lime-400 focus-visible:outline-none">
            Use email instead
          </summary>
          <div className="mt-2 rounded-2xl bg-[var(--surface-card)] p-5 text-ink-900">
            <SignInForm withGoogle={false} />
          </div>
        </details>
      </div>
    </div>
  );
}
