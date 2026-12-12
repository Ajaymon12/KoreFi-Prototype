"use client";
import { useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { mc } from "@/lib/moncafe/client";
import type { AgentReply } from "@/lib/mvp3/agents";

/** Changes to the staff schedule, under a chat reply. Nothing happens until one is pressed. */
export function ScheduleButtons({ buttons }: { buttons: NonNullable<AgentReply["scheduleButtons"]> }) {
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (result) return <p role="status" className="text-body-md text-(--color-text-primary)">{result}</p>;
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-2">
        {buttons.map((b) => (
          <Button
            key={b.label}
            size="sm"
            label={b.label}
            isLoading={busy === b.label}
            isDisabled={!!busy && busy !== b.label}
            onClick={() => {
              setBusy(b.label);
              setError(null);
              (b.action.do === "runTime" ? mc.setScheduleRunTime(b.action.time) : mc.changeSchedule(b.action))
                .then(setResult, (e: Error) => setError(e.message))
                .finally(() => setBusy(null));
            }}
          />
        ))}
      </div>
      {error && <p role="alert" className="text-body-sm text-(--color-text-danger)">{error}</p>}
    </div>
  );
}
