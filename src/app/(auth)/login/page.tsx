import type { Metadata } from "next";
import localFont from "next/font/local";
import { Suspense } from "react";
import { hasSupabaseEnv } from "@/lib/env";
import { NotConfiguredNotice } from "@/features/auth/components/auth-card";
import { LoginWelcome } from "@/features/auth/components/login-welcome";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

// Welcome-screen type (SIL Open Font Licence, see app/fonts/*-LICENSE.txt).
const fraunces = localFont({
  src: [
    { path: "../../fonts/fraunces-latin-700-normal.woff2", weight: "700" },
    { path: "../../fonts/fraunces-latin-900-normal.woff2", weight: "900" },
  ],
  variable: "--font-fraunces",
  display: "swap",
});
const caveat = localFont({
  src: "../../fonts/caveat-latin-700-normal.woff2",
  weight: "700",
  variable: "--font-caveat",
  display: "swap",
});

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
