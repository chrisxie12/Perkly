"use client";

import { useActionState, useState } from "react";
import { FieldError, Input, Label, NativeSelect, Textarea } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/features/auth/components/form-message";
import { SubmitButton } from "@/features/auth/components/submit-button";
import { idleState, type FormState } from "@/features/auth/types";
import {
  cancelEvent,
  decideRegistration,
  deleteEvent,
  duplicateEvent,
  eventLifecycle,
  rescheduleEvent,
  sendAnnouncement,
  setDoorHelper,
  setQuestions,
} from "../actions";
import type { EventPage } from "../model";
import { utcToZonedInput } from "../time";

type Act = (prev: FormState, fd: FormData) => Promise<FormState>;

function Hidden({ base, postId, extra }: { base: string; postId: string; extra?: Record<string, string> }) {
  return (
    <>
      <input type="hidden" name="base" value={base} />
      <input type="hidden" name="postId" value={postId} />
      {Object.entries(extra ?? {}).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
    </>
  );
}

/** One-button step (publish, unpublish, archive, duplicate, delete), with a confirmation where it matters. */
export function StepButton({
  action,
  base,
  postId,
  label,
  extra,
  confirm,
  variant = "secondary",
}: {
  action: Act;
  base: string;
  postId: string;
  label: string;
  extra?: Record<string, string>;
  confirm?: string;
  variant?: "primary" | "secondary" | "ghost";
}) {
  const [state, run] = useActionState(action, idleState);
  return (
    <form
      action={run}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      <Hidden base={base} postId={postId} extra={extra} />
      <SubmitButton size="sm" variant={variant}>
        {label}
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

/** The buttons an event has at each stage of its life. */
export function LifecycleBar({ page, base }: { page: EventPage; base: string }) {
  const id = page.post.id;
  const lc = page.event.lifecycle;
  const started = page.event.phase !== "upcoming";
  return (
    <div className="flex flex-wrap items-start gap-2">
      {lc === "draft" && (
        <StepButton action={eventLifecycle} base={base} postId={id} extra={{ step: "publish" }} label="Publish" variant="primary" />
      )}
      {lc === "published" && (
        <StepButton
          action={eventLifecycle}
          base={base}
          postId={id}
          extra={{ step: "unpublish" }}
          label="Back to draft"
          confirm="Hide this event from students and make it a draft again? Only possible while nobody has registered."
        />
      )}
      {lc === "published" && started && (
        <StepButton
          action={eventLifecycle}
          base={base}
          postId={id}
          extra={{ step: "complete" }}
          label="Mark completed"
          confirm="Mark this event as completed? Pending and waitlisted registrations will be closed."
        />
      )}
      {(lc === "cancelled" || lc === "completed" || (lc === "published" && page.event.phase === "ended")) && (
        <StepButton
          action={eventLifecycle}
          base={base}
          postId={id}
          extra={{ step: "archive" }}
          label="Archive"
          confirm="Archive this event? Students won't see it any more. Its records are kept."
        />
      )}
      <StepButton action={duplicateEvent} base={base} postId={id} label="Duplicate" />
      {lc === "draft" && page.event.going === 0 && (
        <StepButton
          action={deleteEvent}
          base={base}
          postId={id}
          label="Delete draft"
          variant="ghost"
          confirm="Delete this draft for good?"
        />
      )}
    </div>
  );
}

export function CancelForm({ base, postId }: { base: string; postId: string }) {
  const [state, run] = useActionState(cancelEvent, idleState);
  return (
    <form
      action={run}
      className="space-y-3"
      onSubmit={(e) => {
        if (!window.confirm("Cancel this event? Everyone registered is told, and tickets stop working.")) e.preventDefault();
      }}
    >
      <Hidden base={base} postId={postId} />
      <div>
        <Label htmlFor="cancel-reason">Why is it cancelled?</Label>
        <Textarea id="cancel-reason" name="reason" rows={2} maxLength={500} invalid={Boolean(state.fieldErrors?.reason)} />
        {state.fieldErrors?.reason && <FieldError>{state.fieldErrors.reason}</FieldError>}
      </div>
      <SubmitButton variant="secondary" size="sm">
        Cancel event
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

export function RescheduleForm({ base, page }: { base: string; page: EventPage }) {
  const [state, run] = useActionState(rescheduleEvent, idleState);
  const tz = page.event.timezone;
  const e = state.fieldErrors ?? {};
  return (
    <form action={run} className="space-y-3">
      <Hidden base={base} postId={page.post.id} extra={{ timezone: tz }} />
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <Label htmlFor="rs-start">New start</Label>
          <Input
            id="rs-start"
            name="startsAt"
            type="datetime-local"
            defaultValue={utcToZonedInput(page.event.starts_at, tz)}
            invalid={Boolean(e.startsAt)}
          />
          {e.startsAt && <FieldError>{e.startsAt}</FieldError>}
        </div>
        <div>
          <Label htmlFor="rs-end">New end</Label>
          <Input
            id="rs-end"
            name="endsAt"
            type="datetime-local"
            defaultValue={utcToZonedInput(page.event.ends_at, tz)}
            invalid={Boolean(e.endsAt)}
          />
        </div>
        <div>
          <Label htmlFor="rs-close">Registration closes</Label>
          <Input
            id="rs-close"
            name="registrationClosesAt"
            type="datetime-local"
            defaultValue={utcToZonedInput(page.event.registration_closes_at, tz)}
          />
        </div>
      </div>
      <p className="text-sm text-ink-600">
        Times in {tz.replace(/_/g, " ")}. Everyone registered is told the new time, and reminders start again.
      </p>
      <SubmitButton variant="secondary" size="sm">
        Reschedule
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

export function AnnounceForm({ base, postId }: { base: string; postId: string }) {
  const [state, run] = useActionState(sendAnnouncement, idleState);
  const e = state.fieldErrors ?? {};
  return (
    <form action={run} className="space-y-3">
      <Hidden base={base} postId={postId} />
      <div>
        <Label htmlFor="an-title">Title</Label>
        <Input id="an-title" name="title" maxLength={100} invalid={Boolean(e.title)} />
        {e.title && <FieldError>{e.title}</FieldError>}
      </div>
      <div>
        <Label htmlFor="an-body">Message</Label>
        <Textarea id="an-body" name="body" rows={3} maxLength={500} invalid={Boolean(e.body)} />
        {e.body && <FieldError>{e.body}</FieldError>}
      </div>
      <p className="text-sm text-ink-600">Goes to everyone registered, waiting or on the waitlist. Up to 5 a day.</p>
      <SubmitButton variant="secondary" size="sm">
        Send announcement
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

export function QuestionsForm({ base, page, locked }: { base: string; page: EventPage; locked: boolean }) {
  const [state, run] = useActionState(setQuestions, idleState);
  const qs = page.questions;
  return (
    <form action={run} className="space-y-3">
      <Hidden base={base} postId={page.post.id} />
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-[1fr_9rem_auto] sm:items-end">
          <div>
            <Label htmlFor={`q${i}`}>Question {i + 1}</Label>
            <Input id={`q${i}`} name={`q${i}`} defaultValue={qs[i]?.prompt ?? ""} maxLength={200} disabled={locked} />
          </div>
          <NativeSelect
            name={`k${i}`}
            defaultValue={qs[i]?.kind ?? "text"}
            aria-label={`Answer type for question ${i + 1}`}
            disabled={locked}
          >
            <option value="text">Written answer</option>
            <option value="yes_no">Yes or no</option>
          </NativeSelect>
          <label className="flex items-center gap-2 pb-2 text-sm">
            <input
              type="checkbox"
              name={`r${i}`}
              defaultChecked={qs[i]?.required ?? false}
              disabled={locked}
              className="size-4 accent-blue-600"
            />{" "}
            Required
          </label>
        </div>
      ))}
      {locked ? (
        <p className="text-sm text-ink-600">People have registered, so the questions are fixed.</p>
      ) : (
        <SubmitButton variant="secondary" size="sm">
          Save questions
        </SubmitButton>
      )}
      <FormMessage state={state} />
    </form>
  );
}

/** Approve or decline one pending registration, with an optional note to the student. */
export function DecideButtons({ base, postId, userId }: { base: string; postId: string; userId: string }) {
  const [state, run] = useActionState(decideRegistration, idleState);
  const [noting, setNoting] = useState(false);
  if (state.status === "success") return <FormMessage state={state} />;
  return (
    <form action={run} className="space-y-2">
      <Hidden base={base} postId={postId} extra={{ userId }} />
      {noting && <Input name="note" maxLength={300} placeholder="Note to the student (optional)" aria-label="Note to the student" />}
      <div className="flex flex-wrap gap-2">
        <SubmitButton size="sm" name="decision" value="approve">
          Approve
        </SubmitButton>
        <SubmitButton size="sm" variant="secondary" name="decision" value="decline">
          Decline
        </SubmitButton>
        {!noting && (
          <Button type="button" size="sm" variant="ghost" onClick={() => setNoting(true)}>
            Add a note
          </Button>
        )}
      </div>
      <FormMessage state={state} />
    </form>
  );
}

/** Door helpers for one event: chosen from the organisation's members. */
export function HelpersForm({
  base,
  postId,
  helpers,
  candidates,
}: {
  base: string;
  postId: string;
  helpers: { user_id: string; name: string }[];
  candidates: { user_id: string; name: string }[];
}) {
  const [state, run] = useActionState(setDoorHelper, idleState);
  const free = candidates.filter((c) => !helpers.some((h) => h.user_id === c.user_id));
  return (
    <div className="space-y-3">
      {helpers.length === 0 ? (
        <p className="text-sm text-ink-600">No door helpers yet.</p>
      ) : (
        <ul className="divide-y divide-ink-200 rounded-2xl bg-white ring-1 ring-ink-200">
          {helpers.map((h) => (
            <li key={h.user_id} className="flex items-center justify-between gap-2 px-4 py-2">
              <span>{h.name}</span>
              <form action={run}>
                <Hidden base={base} postId={postId} extra={{ userId: h.user_id, add: "0" }} />
                <SubmitButton size="sm" variant="ghost">
                  Remove
                </SubmitButton>
              </form>
            </li>
          ))}
        </ul>
      )}
      {free.length > 0 && (
        <form action={run} className="flex flex-wrap items-end gap-2">
          <Hidden base={base} postId={postId} extra={{ add: "1" }} />
          <div className="min-w-48 flex-1">
            <Label htmlFor="helper">Add a member as door helper</Label>
            <NativeSelect id="helper" name="userId" defaultValue="">
              <option value="" disabled>
                Choose…
              </option>
              {free.map((c) => (
                <option key={c.user_id} value={c.user_id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </div>
          <SubmitButton size="sm" variant="secondary">
            Add
          </SubmitButton>
        </form>
      )}
      <FormMessage state={state} />
      <p className="text-sm text-ink-600">
        Door helpers can scan tickets and find people by name for this event only. They can&apos;t edit it or see the attendee list.
      </p>
    </div>
  );
}
