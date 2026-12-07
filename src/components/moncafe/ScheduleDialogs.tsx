"use client";
// Changing the staff schedule from its dashboard. Both dialogs say who gets a message before anything is sent.
import { useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { mc, useMc } from "@/lib/moncafe/client";
import { ROLES } from "@/lib/moncafe/knowledge";
import type { ScheduleAction } from "@/lib/moncafe/server/invites";
import type { SeenShift } from "@/lib/moncafe/server/weeks";
import { dayName, shiftTimes } from "./scheduleText";

const first = (n: string) => n.split(" ")[0];
const body = "space-y-3 px-4 pt-1 pb-3 text-body-md text-(--color-text-primary)";

/** Runs one change, and keeps what happened to show in place of the buttons. */
function useChange() {
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = (key: string, a: ScheduleAction) => {
    setBusy(key);
    setError(null);
    mc.changeSchedule(a)
      .then(setDone, (e: Error) => setError(e.message))
      .finally(() => setBusy(null));
  };
  return { busy, done, error, run };
}

const Result = ({ text, onClose }: { text: string; onClose: () => void }) => (
  <>
    <p role="status">{text}</p>
    <div className="flex justify-end">
      <Button label="Done" onClick={onClose} />
    </div>
  </>
);
const Problem = ({ text }: { text: string | null }) => text && <p role="alert" className="text-(--color-text-danger)">{text}</p>;

export function ShiftDialog({ week, shift: s, onClose }: { week: string; shift: SeenShift; onClose: () => void }) {
  const shift = { date: s.date, outlet: s.outlet, part: s.part, role: s.role, person: s.person };
  const { data, error } = useMc(() => mc.whoCanTake(week, shift));
  const c = useChange();
  const out = s.status === "out";
  // The person most likely to say yes, as in the AI insight. The list starts with the same outlet, so they can be further
  // down. 0.5 is someone with no record.
  const top = Math.max(0.5, ...(data ?? []).map((x) => x.chance));
  const suggested = top > 0.5 && data!.length > 1 ? data!.find((x) => x.chance === top) : undefined;
  return (
    <Dialog isOpen onOpenChange={(v) => !v && onClose()} width={460}>
      <DialogHeader
        title={out || !s.person ? "Find cover" : `${s.person}'s shift`}
        subtitle={`${s.outlet} · ${ROLES[s.role]} · ${dayName(s.date, { weekday: "short", month: "short", day: "numeric" })}, ${shiftTimes(s)}`}
        onOpenChange={onClose}
      />
      <div className={body}>
        {c.done ? (
          <Result text={c.done} onClose={onClose} />
        ) : s.asked ? (
          <p>Waiting for {s.asked} to reply.</p>
        ) : (
          <>
            {!out && s.person && (
              <div className="flex items-center justify-between gap-3">
                <span>Can&apos;t {first(s.person)} work?</span>
                <Button size="sm" className="shrink-0" label="Mark as can't work" isLoading={c.busy === "out"} isDisabled={!!c.busy} onClick={() => c.run("out", { do: "out", week, shift })} />
              </div>
            )}
            <div>
              <p className="font-medium">{out || !s.person ? "Who should take it?" : "Give it to someone else"}</p>
              {!data && !error && <Skeleton width="100%" height={160} />}
              {data?.length === 0 && <p className="mt-1 text-(--color-text-secondary)">Nobody else can take this shift within the rules.</p>}
              <ul className="mt-1 divide-y divide-(--color-border-default)">
                {data?.map((x) => (
                  <li key={x.name} className="flex items-center justify-between gap-3 py-2">
                    <div className="min-w-0">
                      {x.name}
                      {x === suggested && <span className="ml-2 text-body-sm text-(--color-text-success)">Suggested</span>}
                      <div className="text-body-sm text-(--color-text-secondary)">{[x.outlet !== s.outlet && x.outlet, x.said, `${x.hours} h that week`, !x.telegram && "not on Telegram"].filter(Boolean).join(" · ")}</div>
                    </div>
                    <Button size="sm" className="shrink-0" label={x.ask ? `Ask ${first(x.name)}` : "Give shift"} isLoading={c.busy === x.name} isDisabled={!!c.busy} onClick={() => c.run(x.name, { do: "take", week, shift, name: x.name })} />
                  </li>
                ))}
              </ul>
            </div>
            {!!data?.length && <p className="text-body-sm text-(--color-text-secondary)">{data.some((x) => x.ask) ? "Ask sends a Telegram message, and they can say no. " : ""}Give shift changes the schedule straight away, so check with them first.</p>}
          </>
        )}
        <Problem text={c.error ?? error?.message ?? null} />
      </div>
    </Dialog>
  );
}

export function InviteDialog({ week, names, onClose }: { week: string; names: string[]; onClose: () => void }) {
  const c = useChange();
  return (
    <Dialog isOpen onOpenChange={(v) => !v && onClose()} width={420}>
      <DialogHeader title="Invite staff" onOpenChange={onClose} />
      <div className={body}>
        {c.done ? (
          <Result text={c.done} onClose={onClose} />
        ) : (
          <>
            <p>This sends {names.join(", ")} their shifts in the Telegram staff group, and asks if they can work them.</p>
            <div className="flex justify-end">
              <Button variant="primary" label="Send invites" isLoading={!!c.busy} onClick={() => c.run("invite", { do: "invite", week })} />
            </div>
          </>
        )}
        <Problem text={c.error} />
      </div>
    </Dialog>
  );
}
