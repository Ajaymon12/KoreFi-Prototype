"use client";
import { useState } from "react";
import { Button } from "@/components/shadcn/button";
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
            variant="secondary"
            size="sm"
            disabled={!!busy && busy !== b.label}
            loading={busy === b.label}
            key={b.label}
            onClick={() => {
              setBusy(b.label);
              setError(null);
              (b.action.do === "runTime" ? mc.setScheduleRunTime(b.action.time) : mc.changeSchedule(b.action))
                .then(setResult, (e: Error) => setError(e.message))
                .finally(() => setBusy(null));
            }}
          >
            {b.label}
          </Button>
        ))}
      </div>
      {error && <p role="alert" className="text-body-sm text-(--color-text-danger)">{error}</p>}
    </div>
  );
}
