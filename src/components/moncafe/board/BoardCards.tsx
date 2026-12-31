"use client";
// What Kori's reply shows after it builds or changes a board (Figma "Korefi – Agents" › Ask Kori): pin the new one, or
// read the change and keep or undo it.
import { useState } from "react";
import { Button } from "@/components/shadcn/button";
import { useAgents } from "@/components/mvp3/AgentsProvider";
import { boardChanges, sameBoard, type BoardSpec } from "@/lib/moncafe/boards";
import type { AgentReply } from "@/lib/mvp3/agents";

type Made = NonNullable<AgentReply["board"]>;
const box = "space-y-3 rounded-large border border-(--color-border-default) bg-(--color-background-secondary) p-3 text-body-md text-(--color-text-primary)";
const quiet = "text-body-sm text-(--color-text-secondary)";

export function BoardCard({ made, last }: { made: Made; last: boolean }) {
  return made.kind === "built" ? <Built id={made.id} last={last} /> : <Changed made={made} last={last} />;
}

function Built({ id, last }: { id: string; last: boolean }) {
  const { dashboards, pinDashboard, send, busy } = useAgents();
  const d = dashboards.find((x) => x.id === id);
  if (!d) return <p className={quiet}>This dashboard was deleted.</p>;
  if (!last && !d.pinned) return null;
  return (
    <div className={box}>
      <p>{d.pinned ? "It's in your side menu." : "Keep it in your side menu?"}</p>
      <div className="flex flex-wrap gap-2 empty:hidden">
        {!d.pinned && <Button size="sm" onClick={() => pinDashboard(id, true)}>Pin it</Button>}
        {last && <Button size="sm" variant="outline" disabled={busy} onClick={() => send(`Send me the figures on "${d.title}" on a schedule`)}>Send on a schedule</Button>}
      </div>
      {!d.pinned && <p className={quiet}>It&apos;s also saved on the Dashboards page.</p>}
    </div>
  );
}

function Changed({ made, last }: { made: Extract<Made, { kind: "change" }>; last: boolean }) {
  const { dashboards, keepBoard, undoPreview, saveAsNewBoard, setCanvas } = useAgents();
  const [state, setState] = useState<"" | "saving" | "new">("");
  const [error, setError] = useState("");
  const d = dashboards.find((x) => x.id === made.id);
  if (!d?.board) return null;
  const waiting = sameBoard(d.preview, made.to);
  const inPlace = !waiting && sameBoard(d.board, made.to);
  const run = (job: () => Promise<unknown>, then: "" | "new" = "") => {
    setState("saving");
    setError("");
    job().then(
      () => setState(then),
      (e: unknown) => (setState(""), setError(`Couldn't save it. ${e instanceof Error ? e.message : ""}`)),
    );
  };
  const saveNew = async () => {
    const id = await saveAsNewBoard(made.id);
    setCanvas(`dash:${id}`);
  };
  const back = (s: BoardSpec) => run(() => keepBoard(made.id, s));
  return (
    <div className={box}>
      <p className="font-medium">Change to {made.from.title}</p>
      <dl className="space-y-1">
        {boardChanges(made.from, made.to).map((c) => (
          <div key={c.label} className="flex gap-3">
            <dt className="w-28 shrink-0 text-(--color-text-secondary)">{c.label}</dt>
            <dd className="min-w-0"><span className="text-(--color-text-secondary)">{c.from} ›</span> {c.to}</dd>
          </div>
        ))}
      </dl>
      {waiting ? (
        <>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" loading={state === "saving"} onClick={() => run(() => keepBoard(made.id))}>Keep</Button>
            <Button size="sm" variant="outline" disabled={state === "saving"} onClick={() => undoPreview(made.id)}>Undo</Button>
            <Button size="sm" variant="ghost" disabled={state === "saving"} onClick={() => run(saveNew, "new")}>Save as a new dashboard</Button>
          </div>
          <p className={quiet}>Keep changes it for everyone who uses this dashboard.</p>
        </>
      ) : inPlace ? (
        <div className="flex items-center justify-between gap-2">
          <p className={quiet}>Kept. The dashboard is updated.</p>
          {last && <Button size="sm" variant="outline" loading={state === "saving"} onClick={() => back(made.from)}>Undo</Button>}
        </div>
      ) : (
        <p className={quiet}>{state === "new" ? "Saved as a new dashboard." : "Not in use."}</p>
      )}
      {error && <p role="alert" className="text-body-sm text-(--color-text-danger)">{error}</p>}
    </div>
  );
}
