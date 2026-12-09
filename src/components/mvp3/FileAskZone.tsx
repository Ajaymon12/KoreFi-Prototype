"use client";
// The composer while a Mon' Cafe run is paused for a file (Auto ordering's shifts or order list): drop a CSV or
// Excel file, try the sample, or type (a pasted Google Sheet link counts). The file goes to the engine for real.
import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import { cn } from "@/lib/utils";
import { sampleFileUrl } from "@/lib/moncafe/client";
import type { AgentReply } from "@/lib/mvp3/agents";
import { useAgents } from "./AgentsProvider";

const link = "text-body-sm text-(--color-text-secondary) outline-none hover:text-(--color-text-primary) focus-visible:outline-2 focus-visible:outline-(--color-focus-primary)";

export function FileAskZone({ ask, busy, onType }: { ask: NonNullable<AgentReply["fileAsk"]>; busy: boolean; onType: () => void }) {
  const { sendAgentFile } = useAgents();
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const take = (list: FileList | null) => {
    const f = list?.[0];
    if (f && !busy) sendAgentFile(f);
  };
  // Demo: this week's shifts from the KoreFi schedule (or the Settings order list), as a CSV, sent like a dropped file.
  const sample = async () => {
    setError(null);
    const res = await fetch(sampleFileUrl(ask.kind)).catch(() => null);
    if (!res?.ok) return setError(((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? "Couldn't make the sample.");
    sendAgentFile(new File([await res.blob()], `moncafe-${ask.kind}-sample.csv`, { type: "text/csv" }));
  };
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        take(e.dataTransfer.files);
      }}
      className={cn("flex flex-col items-center gap-3 rounded-[20px] border border-dashed px-4 py-5 text-center transition-colors", dragging ? "border-(--color-text-primary) bg-(--color-neutral-lightest)" : "border-(--color-border-emphasized) bg-(--color-background-secondary)")}
    >
      <input
        ref={fileRef}
        type="file"
        accept=".csv,.xlsx,.xls"
        hidden
        onChange={(e) => {
          take(e.target.files);
          e.target.value = "";
        }}
      />
      <Upload className="size-5 text-(--color-text-secondary)" aria-hidden />
      <p className="text-body-md text-(--color-text-primary)">
        {busy ? (
          "Reading it…"
        ) : (
          <>
            Drop {ask.label.toLowerCase()} here (CSV or Excel) or{" "}
            <button type="button" onClick={() => fileRef.current?.click()} className="font-medium underline underline-offset-2 outline-none focus-visible:outline-2 focus-visible:outline-(--color-focus-primary)">
              browse
            </button>
          </>
        )}
      </p>
      {error && <p className="text-body-sm text-(--color-text-danger)">{error}</p>}
      <p className="flex flex-wrap items-center justify-center gap-2 text-body-sm text-(--color-text-tertiary)">
        <button type="button" disabled={busy} onClick={() => void sample()} className={link}>
          Use the sample file
        </button>
        ·
        <a href={sampleFileUrl(ask.kind)} className={link}>
          Download the sample
        </a>
        ·
        <button type="button" onClick={onType} className={link}>
          Paste a Google Sheet link
        </button>
      </p>
    </div>
  );
}
