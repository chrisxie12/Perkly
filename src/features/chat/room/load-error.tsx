"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { RotateCw } from "lucide-react";

/** Shown when a chat's messages didn't load: never an empty chat, which would look like nobody wrote. */
export function ChatLoadError() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <div role="alert" className="mx-auto mt-10 max-w-sm rounded-3xl bg-white p-6 text-center shadow-sm ring-1 ring-ink-200/70">
      <p className="font-display text-lg font-bold text-ink-900">Messages didn&apos;t load</p>
      <p className="mt-1 text-sm text-ink-600">Check your connection, then try again. Nothing in this chat has changed.</p>
      <button
        type="button"
        onClick={() => startTransition(() => router.refresh())}
        disabled={pending}
        className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-full bg-blue-600 px-5 text-sm font-semibold text-white disabled:opacity-70"
      >
        <RotateCw className={pending ? "size-4 animate-spin" : "size-4"} aria-hidden />
        {pending ? "Trying again…" : "Try again"}
      </button>
    </div>
  );
}
