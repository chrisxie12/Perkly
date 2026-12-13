"use client";

import { useActionState, useState } from "react";
import { FormMessage } from "@/features/auth/components/form-message";
import { SubmitButton } from "@/features/auth/components/submit-button";
import { idleState } from "@/features/auth/types";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { decideCampusCheck, setCampusArea } from "../campus-actions";

export function DecideCampusCheck({ id }: { id: string }) {
  const [state, run] = useActionState(decideCampusCheck, idleState);
  const [rejecting, setRejecting] = useState(false);
  if (state.status === "success") return <FormMessage state={state} />;
  return (
    <div className="mt-3">
      <form action={run} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="id" value={id} />
        {rejecting ? (
          <>
            <label className="min-w-56 flex-1 text-sm font-semibold text-ink-800">
              Reason the student will see
              <Input
                name="reason"
                required
                minLength={3}
                maxLength={300}
                defaultValue="The check came from outside the campus area."
                className="mt-1"
              />
            </label>
            <SubmitButton name="decision" value="reject" variant="secondary" size="sm">
              Reject
            </SubmitButton>
            <Button type="button" variant="ghost" size="sm" onClick={() => setRejecting(false)}>
              Cancel
            </Button>
          </>
        ) : (
          <>
            <SubmitButton name="decision" value="approve" size="sm">
              Approve badge
            </SubmitButton>
            <Button type="button" variant="secondary" size="sm" onClick={() => setRejecting(true)}>
              Reject…
            </Button>
          </>
        )}
      </form>
      <FormMessage state={state} />
    </div>
  );
}

export function CampusAreaForm({
  institutionId,
  lat,
  lng,
  radius,
}: {
  institutionId: string;
  lat: number | null;
  lng: number | null;
  radius: number | null;
}) {
  const [state, run] = useActionState(setCampusArea, idleState);
  const [here, setHere] = useState<{ lat: string; lng: string } | null>(null);
  const [locating, setLocating] = useState(false);
  return (
    <form action={run} className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_0.8fr_auto] sm:items-end">
      <input type="hidden" name="institutionId" value={institutionId} />
      <label className="text-sm font-semibold text-ink-800">
        Latitude
        <Input
          key={here?.lat ?? "lat"}
          name="lat"
          inputMode="decimal"
          required
          defaultValue={here?.lat ?? lat ?? ""}
          placeholder="5.556000"
          className="mt-1"
        />
      </label>
      <label className="text-sm font-semibold text-ink-800">
        Longitude
        <Input
          key={here?.lng ?? "lng"}
          name="lng"
          inputMode="decimal"
          required
          defaultValue={here?.lng ?? lng ?? ""}
          placeholder="-0.196000"
          className="mt-1"
        />
      </label>
      <label className="text-sm font-semibold text-ink-800">
        Radius (m)
        <Input name="radius" inputMode="numeric" required defaultValue={radius ?? 800} className="mt-1" />
      </label>
      <SubmitButton size="sm">Save area</SubmitButton>
      <div className="sm:col-span-4">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          loading={locating}
          onClick={() => {
            if (!navigator.geolocation) return;
            setLocating(true);
            navigator.geolocation.getCurrentPosition(
              (p) => {
                setHere({ lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6) });
                setLocating(false);
              },
              () => setLocating(false),
              { enableHighAccuracy: true, timeout: 15000 },
            );
          }}
        >
          Use where I am now (stand in the middle of campus)
        </Button>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
