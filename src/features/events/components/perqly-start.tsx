"use client";

import { useActionState } from "react";
import { Label, NativeSelect } from "@/components/ui/input";
import { FormMessage } from "@/features/auth/components/form-message";
import { SubmitButton } from "@/features/auth/components/submit-button";
import { idleState } from "@/features/auth/types";
import { startPerqlyEvent } from "../actions";

/** Choose the school; its Perqly organisation is made on first use (Perqly admins only). */
export function PerqlyStart({ schools }: { schools: { id: string; short_name: string; name: string }[] }) {
  const [state, run] = useActionState(startPerqlyEvent, idleState);
  return (
    <form action={run} className="space-y-3">
      <div>
        <Label htmlFor="institutionId">School</Label>
        <NativeSelect id="institutionId" name="institutionId" defaultValue="">
          <option value="" disabled>
            Choose…
          </option>
          {schools.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </NativeSelect>
      </div>
      <SubmitButton size="sm">Continue</SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}
