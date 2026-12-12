"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { hasSupabaseEnv } from "@/lib/env";

export const SIGNUP_INTENT_COOKIE = "perqly_signup_intent";

/** Google's "G" mark, as its sign-in branding guidelines require on the button. */
function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="size-5" aria-hidden>
      <path
        fill="#FFC107"
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
      />
      <path
        fill="#FF3D00"
        d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

function AppleMark() {
  return (
    <svg viewBox="0 0 17 20" className="h-5 w-[17px]" fill="currentColor" aria-hidden>
      <path d="M14.1 10.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9C3.6 4.8 2 5.8 1.1 7.3c-1.9 3.2-.5 8 1.3 10.6.9 1.3 2 2.7 3.3 2.6 1.3-.1 1.8-.9 3.4-.9s2 .9 3.4.8c1.4 0 2.3-1.3 3.2-2.6 1-1.5 1.4-2.9 1.4-3-.1 0-2.9-1.1-3-4.2zM11.5 2.9c.7-.9 1.2-2 1.1-3.2-1 0-2.3.7-3 1.6-.7.8-1.2 2-1.1 3.1 1.2.1 2.3-.6 3-1.5z" />
    </svg>
  );
}

type Provider = "google" | "apple";
type Look = "light" | "dark" | "glass";

const LOOKS: Record<Look, string> = {
  light: "rounded-xl bg-white text-ink-900 ring-1 ring-ink-300 ring-inset hover:bg-ink-50 focus-visible:ring-2 focus-visible:ring-blue-500",
  dark: "rounded-full bg-[#0f0a1a] text-white hover:bg-black focus-visible:ring-2 focus-visible:ring-lime-400",
  glass: "rounded-full bg-white/15 text-white hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-lime-400",
};

const NAMES: Record<Provider, string> = { google: "Google", apple: "Apple" };

/**
 * Starts "Continue with Google" or "Continue with Apple". The browser client stores the PKCE
 * verifier in a cookie, then Supabase sends the person to the provider and back to /auth/callback.
 * `prepare` runs first; returning a string stops it and shows that message.
 */
export function OAuthButton({
  provider,
  next,
  prepare,
  label,
  look = "light",
}: {
  provider: Provider;
  next?: string | null;
  prepare?: () => { intent?: "student" | "merchant" } | string;
  label?: string;
  look?: Look;
}) {
  const name = NAMES[provider];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    setError(null);
    if (!hasSupabaseEnv()) {
      setError("Sign-in isn't available in this environment yet.");
      return;
    }
    const ready = prepare ? prepare() : {};
    if (typeof ready === "string") {
      setError(ready);
      return;
    }
    setBusy(true);
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = ready.intent
      ? `${SIGNUP_INTENT_COOKIE}=${ready.intent}; Path=/auth; Max-Age=900; SameSite=Lax${secure}`
      : `${SIGNUP_INTENT_COOKIE}=; Path=/auth; Max-Age=0; SameSite=Lax${secure}`;
    const callback = new URL("/auth/callback", location.origin);
    if (next) callback.searchParams.set("next", next);
    const { error: oauthError } = await createClient().auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: callback.toString(),
        ...(provider === "google" ? { queryParams: { prompt: "select_account" } } : {}),
      },
    });
    if (oauthError) {
      setBusy(false);
      setError(`${name} sign-in isn't available right now. Use your email instead.`);
    }
  };

  return (
    <div>
      <button
        type="button"
        onClick={start}
        disabled={busy}
        className={`flex h-14 w-full items-center justify-center gap-3 text-base font-semibold transition-colors focus-visible:outline-none disabled:opacity-60 ${LOOKS[look]}`}
      >
        {provider === "google" ? <GoogleMark /> : <AppleMark />}
        {busy ? `Opening ${name}…` : (label ?? `Continue with ${name}`)}
      </button>
      {error && (
        <p role="alert" className={`mt-2 text-sm font-medium ${look === "light" ? "text-red-700" : "text-orange-200"}`}>
          {error}
        </p>
      )}
    </div>
  );
}

/** The original Google button, kept for the sign-up page and the email sign-in form. */
export function GoogleButton(props: {
  next?: string | null;
  prepare?: () => { intent?: "student" | "merchant" } | string;
  label?: string;
}) {
  return <OAuthButton provider="google" {...props} />;
}

export function OrDivider() {
  return (
    <div className="flex items-center gap-3 text-sm text-ink-500" aria-hidden>
      <span className="h-px flex-1 bg-ink-200" />
      or
      <span className="h-px flex-1 bg-ink-200" />
    </div>
  );
}
