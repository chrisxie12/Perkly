"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { BarChart3, Type } from "lucide-react";
import { idleState } from "@/features/auth/types";
import { cn } from "@/lib/utils";
import { createPost } from "../actions";

type Audience = "everyone" | "campus" | "friends";

/** New post, as in the design: a full purple screen with Text or Poll, and who can see it. */
export function ComposeForm({ firstName, canCampus }: { firstName: string | null; canCampus: boolean }) {
  const [state, action, pending] = useActionState(createPost, idleState);
  const [kind, setKind] = useState<"text" | "poll">("text");
  const [audience, setAudience] = useState<Audience>("everyone");
  const [options, setOptions] = useState(["", ""]);

  const kinds = [
    { id: "text" as const, label: "Text", icon: Type },
    { id: "poll" as const, label: "Poll", icon: BarChart3 },
  ];
  const audiences: { id: Audience; label: string }[] = [
    { id: "everyone", label: "Everyone" },
    ...(canCampus ? [{ id: "campus" as const, label: "My campus" }] : []),
    { id: "friends", label: "Friends" },
  ];

  return (
    <form
      action={action}
      className="theme-fixed flex min-h-dvh flex-col bg-blue-900 px-[1.125rem] pt-[calc(env(safe-area-inset-top)+0.75rem)] pb-[calc(env(safe-area-inset-bottom)+1.5rem)] text-white"
    >
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="audience" value={audience} />
      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col">
        <div className="flex items-center justify-between">
          <Link href="/student" className="px-1 py-3 font-bold">
            Cancel
          </Link>
          <button
            type="submit"
            disabled={pending}
            className="press rounded-full bg-lime-400 px-6 py-3 font-extrabold text-ink-900 disabled:opacity-60"
          >
            {pending ? "Posting…" : "Post"}
          </button>
        </div>

        <p className="mt-3 font-serif text-xl font-bold text-blue-200">What&apos;s on your mind,</p>
        <h1 className="font-serif text-[2.625rem] leading-none font-black tracking-[-0.04em] text-white">
          {firstName ? `${firstName}?` : "you?"}
        </h1>

        <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Kind of post">
          {kinds.map((k) => (
            <button
              key={k.id}
              type="button"
              aria-pressed={kind === k.id}
              onClick={() => setKind(k.id)}
              className={cn(
                "press flex h-11 items-center gap-1.5 rounded-full px-4 text-sm font-extrabold",
                kind === k.id ? "bg-lime-400 text-ink-900" : "border border-white/25 bg-white/15 text-white",
              )}
            >
              <k.icon className="size-[1.125rem]" aria-hidden />
              {k.label}
            </button>
          ))}
        </div>

        <div className="mt-3.5 flex flex-col gap-2.5 rounded-[1.625rem] bg-white p-4 text-ink-900 shadow-[0_8px_24px_rgb(42_15_85/0.14)]">
          <label className="text-xs font-bold text-ink-600">
            {kind === "poll" ? "Your question" : "Your post"}
            <textarea
              name="body"
              required
              maxLength={1000}
              rows={kind === "poll" ? 2 : 5}
              placeholder={kind === "poll" ? "Best place to study during exams?" : "Share something with your school"}
              className="mt-1 block w-full resize-none border-0 bg-transparent text-lg leading-snug font-semibold text-ink-900 outline-none placeholder:font-normal placeholder:text-ink-600"
            />
          </label>
          {kind === "poll" && (
            <>
              {options.map((o, i) => (
                <input
                  key={i}
                  name="option"
                  value={o}
                  maxLength={60}
                  required={i < 2}
                  aria-label={`Option ${i + 1}`}
                  placeholder={`Option ${i + 1}`}
                  onChange={(e) => setOptions((all) => all.map((x, j) => (j === i ? e.target.value : x)))}
                  className="h-[2.875rem] rounded-[0.875rem] border-2 border-blue-100 bg-white px-3.5 text-[0.9375rem] outline-none focus:border-blue-400"
                />
              ))}
              {options.length < 4 && (
                <button
                  type="button"
                  onClick={() => setOptions((all) => [...all, ""])}
                  className="self-start py-1.5 text-sm font-extrabold text-blue-500"
                >
                  + Add option
                </button>
              )}
            </>
          )}
        </div>

        <p className="mt-4 text-[0.8125rem] font-bold text-blue-200">Who can see this</p>
        <div className="mt-2 flex gap-1 rounded-full border border-white/25 bg-white/15 p-1" role="group" aria-label="Who can see this">
          {audiences.map((a) => (
            <button
              key={a.id}
              type="button"
              aria-pressed={audience === a.id}
              onClick={() => setAudience(a.id)}
              className={cn(
                "h-[2.625rem] flex-1 rounded-full text-[0.8125rem] font-bold",
                audience === a.id ? "bg-white text-ink-900" : "text-white",
              )}
            >
              {a.label}
            </button>
          ))}
        </div>

        {state.status === "error" && (
          <p role="alert" className="mt-4 rounded-2xl bg-white px-4 py-3 text-sm font-semibold text-red-700">
            {state.message}
          </p>
        )}
        <div className="flex-1" />
        <p className="mt-6 text-[0.8125rem] text-blue-200">
          {kind === "poll" ? "Poll open for 1 day · one vote each" : "You can edit your post for 15 minutes after posting."}
        </p>
      </div>
    </form>
  );
}
