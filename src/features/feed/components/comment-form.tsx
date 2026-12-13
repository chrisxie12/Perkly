"use client";

import { useActionState, useEffect, useRef } from "react";
import { Send } from "lucide-react";
import { idleState } from "@/features/auth/types";
import { addComment } from "../actions";

/** The comment box at the bottom of a post, as in the design. */
export function CommentForm({ postId }: { postId: string }) {
  const [state, action, pending] = useActionState(addComment, idleState);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.status === "success") form.current?.reset();
  }, [state]);
  return (
    <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+0.75rem)] mt-4">
      {state.status === "error" && (
        <p role="alert" className="mb-2 rounded-2xl bg-white px-4 py-2 text-sm font-semibold text-red-700">
          {state.message}
        </p>
      )}
      <form
        ref={form}
        action={action}
        className="flex items-center gap-2 rounded-[1.875rem] bg-white p-2 shadow-[0_8px_24px_rgb(42_15_85/0.14)]"
      >
        <input type="hidden" name="postId" value={postId} />
        <label htmlFor="comment" className="sr-only">
          Comment
        </label>
        <input
          id="comment"
          name="body"
          required
          maxLength={500}
          placeholder="Add a comment"
          autoComplete="off"
          className="h-[2.875rem] min-w-0 flex-1 rounded-full bg-blue-50 px-4 text-[0.9375rem] outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        />
        <button
          type="submit"
          disabled={pending}
          aria-label="Send"
          className="grid size-[2.875rem] shrink-0 place-items-center rounded-full bg-lime-400 text-ink-900 disabled:opacity-60"
        >
          <Send className="size-5" aria-hidden />
        </button>
      </form>
    </div>
  );
}
