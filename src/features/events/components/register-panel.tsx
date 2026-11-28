"use client";

import { useActionState } from "react";
import Link from "next/link";
import { BadgeCheck, Clock, Hourglass, Ticket, Video, XCircle } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Input, Label, NativeSelect } from "@/components/ui/input";
import { FormMessage } from "@/features/auth/components/form-message";
import { SubmitButton } from "@/features/auth/components/submit-button";
import { idleState } from "@/features/auth/types";
import { formatCedis } from "@/features/campus/schemas";
import { useNow } from "@/lib/events/use-now";
import { cancelRegistration, registerForEvent } from "../student-actions";
import { canCancel, registerView, type StudentEventPage } from "../student";
import { formatInZone } from "../time";

type Props = { page: StudentEventPage };

function Price({ page }: Props) {
  const e = page.event;
  if (!e.ticketed || e.student_price === null) return <p className="font-display text-2xl font-extrabold">Free</p>;
  return (
    <div>
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-display text-2xl font-extrabold">{e.student_price === 0 ? "Free" : formatCedis(e.student_price)}</span>
        {e.normal_price !== null && e.normal_price > e.student_price && (
          <span className="text-ink-600 line-through">{formatCedis(e.normal_price)}</span>
        )}
      </p>
      {e.student_price > 0 && <p className="text-sm text-ink-700">Student price, paid at the door. Perqly doesn&apos;t take payment.</p>}
    </div>
  );
}

function CancelForm({ page, label, confirm }: Props & { label: string; confirm: string }) {
  const [state, run] = useActionState(cancelRegistration, idleState);
  return (
    <form
      action={run}
      onSubmit={(ev) => {
        if (!window.confirm(confirm)) ev.preventDefault();
      }}
      className="space-y-2"
    >
      <input type="hidden" name="postId" value={page.post.id} />
      <SubmitButton variant="secondary" size="sm">
        {label}
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

function RegisterForm({ page, label, note }: Props & { label: string; note: string | null }) {
  const [state, run] = useActionState(registerForEvent, idleState);
  return (
    <form action={run} className="space-y-4">
      <input type="hidden" name="postId" value={page.post.id} />
      {page.questions.map((q) => (
        <div key={q.id} className="space-y-1.5">
          <input type="hidden" name={`kind:${q.id}`} value={q.kind} />
          <Label htmlFor={`q-${q.id}`}>
            {q.prompt}
            {q.required ? "" : " (optional)"}
          </Label>
          {q.kind === "yes_no" ? (
            <NativeSelect id={`q-${q.id}`} name={`answer:${q.id}`} required={q.required} defaultValue="">
              <option value="" disabled={q.required}>
                Choose
              </option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </NativeSelect>
          ) : (
            <Input id={`q-${q.id}`} name={`answer:${q.id}`} required={q.required} maxLength={500} />
          )}
        </div>
      ))}
      {note && <p className="text-sm text-ink-700">{note}</p>}
      <SubmitButton className="w-full sm:w-auto">
        <Ticket aria-hidden /> {label}
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

/** The student's place at the event: register, their ticket, the waitlist or approval, or why not. */
export function RegisterPanel({ page }: Props) {
  const e = page.event;
  const now = useNow();
  const view = registerView(e);
  const cancellable = now !== null && canCancel(e, now);
  const cancelNote =
    e.my_registration?.status === "confirmed" && !e.cancellation_allowed
      ? "The organisers don't allow cancelling. Contact them if you can't go."
      : e.cancel_until && e.my_registration?.status === "confirmed"
        ? `You can cancel until ${formatInZone(e.cancel_until, e.timezone)}.`
        : null;

  return (
    <section aria-labelledby="your-place" className="rounded-3xl bg-white p-5 ring-1 ring-ink-200">
      <h2 id="your-place" className="sr-only">
        Your place
      </h2>
      <Price page={page} />
      <div className="mt-4 space-y-3">
        {view.kind === "register" && <RegisterForm page={page} label={view.label} note={view.note} />}
        {view.kind === "closed" && <p className="font-medium text-ink-700">{view.reason}</p>}
        {view.kind === "ticket" && (
          <>
            <p className="flex items-center gap-2 font-semibold text-success">
              <BadgeCheck className="size-5" aria-hidden /> You&apos;re going
            </p>
            {e.my_ticket && (
              <Link href={`/student/campus/tickets/${page.post.id}`} className={buttonVariants()}>
                <Ticket aria-hidden /> Show my ticket
              </Link>
            )}
          </>
        )}
        {view.kind === "attended" && (
          <p className="flex items-center gap-2 font-semibold text-success">
            <BadgeCheck className="size-5" aria-hidden /> You checked in. Thanks for coming.
          </p>
        )}
        {view.kind === "pending" && (
          <p className="flex items-start gap-2 font-medium text-ink-800">
            <Clock className="mt-0.5 size-5 shrink-0 text-blue-600" aria-hidden /> Waiting for the organisers to approve you. We&apos;ll
            tell you their answer.
          </p>
        )}
        {view.kind === "waitlisted" && (
          <p className="flex items-start gap-2 font-medium text-ink-800">
            <Hourglass className="mt-0.5 size-5 shrink-0 text-blue-600" aria-hidden />
            {view.position ? `You're number ${view.position} on the waitlist.` : "You're on the waitlist."} If a place opens up, you&apos;ll
            get it in order and we&apos;ll tell you.
          </p>
        )}
        {view.kind === "rejected" && (
          <div className="flex items-start gap-2 text-ink-800">
            <XCircle className="mt-0.5 size-5 shrink-0 text-red-700" aria-hidden />
            <p>
              The organisers declined your registration.
              {view.note ? <span className="mt-1 block text-sm text-ink-700">Their note: {view.note}</span> : null}
            </p>
          </div>
        )}

        {(view.kind === "ticket" || view.kind === "attended") && e.format !== "physical" && (
          <div className="rounded-2xl bg-blue-50 p-4">
            {e.online_link ? (
              <a href={e.online_link} target="_blank" rel="noopener noreferrer nofollow" className={buttonVariants({ size: "sm" })}>
                <Video aria-hidden /> Join online{e.online_platform ? ` (${e.online_platform})` : ""}
              </a>
            ) : (
              <p className="text-sm text-ink-800">
                <Video className="mr-1 inline size-4 align-[-2px] text-blue-600" aria-hidden />
                {e.online_link_from
                  ? `The joining link shows here from ${formatInZone(e.online_link_from, e.timezone)}.`
                  : "The organisers will share how to join."}
              </p>
            )}
            {e.online_instructions && <p className="mt-2 text-sm whitespace-pre-line text-ink-700">{e.online_instructions}</p>}
          </div>
        )}

        {cancellable && (
          <CancelForm
            page={page}
            label={view.kind === "waitlisted" ? "Leave the waitlist" : view.kind === "pending" ? "Withdraw request" : "Cancel my place"}
            confirm={
              view.kind === "ticket" ? "Cancel your place? Your ticket stops working and the place goes to someone else." : "Are you sure?"
            }
          />
        )}
        {cancelNote && view.kind === "ticket" && <p className="text-sm text-ink-600">{cancelNote}</p>}
      </div>
    </section>
  );
}
