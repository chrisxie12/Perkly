"use client";

import { useActionState } from "react";
import { idleState } from "@/features/auth/types";
import { SubmitButton } from "@/features/auth/components/submit-button";
import { handlePostReport } from "../admin-actions";

export function ReportButtons({ id }: { id: string }) {
  const [state, action] = useActionState(handlePostReport, idleState);
  if (state.status === "success") return <p className="text-sm font-semibold text-ink-700">{state.message}</p>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <form action={action}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="remove" value="1" />
        <SubmitButton size="sm" variant="primary">
          Remove
        </SubmitButton>
      </form>
      <form action={action}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="remove" value="0" />
        <SubmitButton size="sm" variant="secondary">
          Dismiss
        </SubmitButton>
      </form>
      {state.status === "error" && (
        <p role="alert" className="text-sm font-medium text-red-700">
          {state.message}
        </p>
      )}
    </div>
  );
}
