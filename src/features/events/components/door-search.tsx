"use client";

import { useActionState } from "react";
import { Search } from "lucide-react";
import { Input, Label } from "@/components/ui/input";
import { SubmitButton } from "@/features/auth/components/submit-button";
import { doorSearch, type DoorSearchState } from "../actions";

/** At the door, when a student has no phone: find them by name and check them in. */
export function DoorSearch({ postId }: { postId: string }) {
  const [state, run] = useActionState<DoorSearchState, FormData>(doorSearch, { status: "idle" });
  return (
    <section aria-labelledby="door-search" className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-ink-200">
      <h2 id="door-search" className="font-display text-lg font-bold">
        No phone? Find them by name
      </h2>
      <form action={run} className="flex items-end gap-2">
        <input type="hidden" name="postId" value={postId} />
        <div className="flex-1">
          <Label htmlFor="door-name">Name</Label>
          <Input id="door-name" name="query" defaultValue={state.query} autoComplete="off" minLength={2} maxLength={60} />
        </div>
        <SubmitButton variant="secondary">
          <Search aria-hidden /> Find
        </SubmitButton>
      </form>
      {state.message && (
        <p
          role={state.status === "error" ? "alert" : "status"}
          className={state.status === "error" ? "text-sm font-medium text-red-700" : "text-sm font-semibold text-success"}
        >
          {state.message}
        </p>
      )}
      {state.status === "results" &&
        (state.people?.length ? (
          <ul className="divide-y divide-ink-200">
            {state.people.map((p) => (
              <li key={p.user_id} className="flex items-center justify-between gap-3 py-2">
                <div>
                  <p className="font-semibold">{p.name}</p>
                  <p className="text-sm text-ink-600">{p.checked_in_at ? "Already checked in" : `Ticket ${p.code ?? "–"}`}</p>
                </div>
                {!p.checked_in_at && (
                  <form action={run}>
                    <input type="hidden" name="postId" value={postId} />
                    <input type="hidden" name="userId" value={p.user_id} />
                    <input type="hidden" name="query" value={state.query} />
                    <SubmitButton size="sm">Check in</SubmitButton>
                  </form>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-600">Nobody registered by that name. Check the spelling, or ask for their ticket code.</p>
        ))}
      <p className="text-xs text-ink-600">Ask for their student ID before checking someone in by name.</p>
    </section>
  );
}
