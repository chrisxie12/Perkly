import type { Metadata } from "next";
import { Suspense } from "react";
import { hasSupabaseEnv } from "@/lib/env";
import { NotConfiguredNotice } from "@/features/auth/components/auth-card";
import { LoginWelcome } from "@/features/auth/components/login-welcome";
import { caveat, fraunces } from "@/lib/fonts/welcome";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

export default function LoginPage() {
  return (
    <main
      className={`${fraunces.variable} ${caveat.variable} flex min-h-dvh flex-col items-center overflow-x-hidden bg-[#2A0F55] text-white`}
    >
      <h1 className="sr-only">Sign in to Perqly</h1>
      {!hasSupabaseEnv() && (
        <div className="mt-4 w-full max-w-[390px] px-5">
          <NotConfiguredNotice />
        </div>
      )}
      <Suspense>
        <LoginWelcome />
      </Suspense>
    </main>
  );
}
