"use client";
// Runs: every run of this flow, newest first, with how it went, what started it and
// how long it took. Picking one shows it on the steps.
import { CircleCheck, CircleX, Loader, PackageOpen, RefreshCw, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { RunView } from "@/lib/moncafe/pieces";
import { ago } from "../parts";

const TRIGGER: Record<string, string> = { manual: "Run by you", schedule: "Schedule", telegram: "Telegram message", settings: "Costs changed" };
const took = (r: RunView) => (r.finished_at ? `${((Date.parse(r.finished_at) - Date.parse(r.started_at)) / 1000).toFixed(1)} s` : "");

export function RunsPanel({ runs, viewing, onView, onReload, onClose }: { runs: RunView[]; viewing: string | null; onView: (r: RunView) => void; onReload: () => void; onClose: () => void }) {
  return (
    <aside aria-label="Recent runs" className="flex h-full w-[420px] shrink-0 flex-col border-l border-(--color-border-default) bg-(--color-background-secondary)">
      <header className="flex h-[60px] shrink-0 items-center gap-2 border-b border-(--color-border-default) px-4">
        <span className="flex-1 text-[16px] font-medium text-(--color-text-primary)">Runs</span>
        <button type="button" aria-label="Refresh runs" onClick={onReload} className="grid size-7 place-items-center rounded-medium text-(--color-text-secondary) hover:bg-(--color-neutral-lightest)">
          <RefreshCw className="size-4" />
        </button>
        <button type="button" aria-label="Close" onClick={onClose} className="grid size-7 place-items-center rounded-medium text-(--color-text-secondary) hover:bg-(--color-neutral-lightest)">
          <X className="size-4" />
        </button>
      </header>
      {runs.length ? (
        <ul className="min-h-0 flex-1 overflow-y-auto p-2">
          {runs.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => onView(r)} className={cn("flex w-full items-center gap-3 rounded-medium px-3 py-2.5 text-left hover:bg-(--color-neutral-lightest)", viewing === r.id && "bg-(--color-brand-lightest)")}>
                {r.status === "succeeded" ? <CircleCheck className="size-5 shrink-0 text-[#16A34A]" /> : r.status === "failed" ? <CircleX className="size-5 shrink-0 text-[#DC2626]" /> : <Loader className="size-5 shrink-0 animate-spin text-(--color-text-secondary)" />}
                <span className="min-w-0 flex-1">
                  <span className="block text-body-md text-(--color-text-primary)">{r.status === "succeeded" ? "Worked" : r.status === "failed" ? "Didn't finish" : "Running"}</span>
                  <span className="block truncate text-body-sm text-(--color-text-secondary)">
                    {TRIGGER[r.trigger] ?? r.trigger} · {ago(r.started_at)}
                  </span>
                </span>
                <span className="shrink-0 text-body-sm tabular-nums text-(--color-text-secondary)">{took(r)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="grid flex-1 place-items-center text-center text-body-md text-(--color-text-secondary)">
          <span>
            <PackageOpen className="mx-auto mb-2 size-10 text-(--color-text-tertiary)" aria-hidden />
            No runs yet
          </span>
        </div>
      )}
    </aside>
  );
}
