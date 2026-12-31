"use client";
// Version history (builder priority #7): every Publish keeps a numbered version with a note of what changed
// (pieces describeChanges). Restore copies one back into the draft; nothing changes what runs on its own until
// Publish, so the owner can check it first.
import { useEffect, useRef, useState } from "react";
import { Ellipsis, History, X } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/shadcn/dropdown-menu";
import { cn } from "@/lib/utils";
import { sameFlow, toSteps, type FlowDefinition, type FlowVersion } from "@/lib/moncafe/pieces";
import { ago } from "../parts";

type Props = { versions: FlowVersion[]; live?: FlowDefinition; draft: FlowDefinition; /** Viewers see the history but can't bring a version back. */ canRestore: boolean; onRestore: (n: number) => Promise<void>; /** Extra actions: the history then opens from a "More" menu that holds them too. */ menu?: React.ReactNode };

export function Versions({ versions, live, draft, canRestore, onRestore, menu }: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => (document.removeEventListener("mousedown", close), document.removeEventListener("keydown", esc));
  }, [open]);

  const restore = async (n: number) => {
    setBusy(n);
    try {
      await onRestore(n);
      setOpen(false);
    } finally {
      setBusy(null);
      setConfirm(null);
    }
  };

  return (
    <div ref={box} className="relative">
      {menu ? (
        <DropdownMenu>
          <DropdownMenuTrigger aria-label="More: versions, duplicate" className="grid size-8 place-items-center rounded-medium text-(--color-text-primary) hover:bg-(--color-neutral-lightest)">
            <Ellipsis className="size-5" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setOpen(true)}>
              <History className="size-4" aria-hidden />
              Versions{versions.length ? ` (${versions.length})` : ""}
            </DropdownMenuItem>
            {menu}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex h-8 items-center gap-1.5 rounded-medium px-2.5 text-body-sm text-(--color-text-secondary) hover:bg-(--color-neutral-lightest) hover:text-(--color-text-primary)">
          <History className="size-4" aria-hidden />
          Versions{versions.length ? ` (${versions.length})` : ""}
        </button>
      )}
      {open && (
        <div role="dialog" aria-label="Versions" className="absolute top-[calc(100%+6px)] right-0 z-40 flex max-h-[480px] w-[380px] flex-col overflow-hidden rounded-large border border-(--color-border-default) bg-white shadow-[0_16px_48px_rgb(0_0_0/0.16)]">
          <header className="flex items-center gap-2 border-b border-(--color-border-default) px-4 py-3">
            <span className="flex-1 text-body-md font-medium text-(--color-text-primary)">Versions</span>
            <button type="button" aria-label="Close versions" onClick={() => setOpen(false)} className="grid size-7 place-items-center rounded-medium text-(--color-text-secondary) hover:bg-(--color-neutral-lightest)">
              <X className="size-4" />
            </button>
          </header>
          {!versions.length ? (
            <p className="px-4 py-6 text-body-md text-(--color-text-secondary)">Each time you publish, that version is kept here, so you can see what changed and go back to it.</p>
          ) : (
            <ol className="min-h-0 flex-1 divide-y divide-(--color-border-default) overflow-y-auto">
              {versions.map((v, i) => {
                const isLive = i === 0 && sameFlow(live, v.definition);
                const isDraft = sameFlow(draft, v.definition);
                const steps = toSteps(v.definition);
                return (
                  <li key={v.n} className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span className="text-body-md font-medium text-(--color-text-primary)">Version {v.n}</span>
                      {isLive && <span className="rounded-circle bg-(--color-success-lightest) px-2 py-0.5 text-body-sm text-(--color-text-success)">Live</span>}
                      <span className="ml-auto text-body-sm text-(--color-text-tertiary)" title={new Date(v.at).toLocaleString()}>
                        {v.by ? `${v.by}, ` : ""}{ago(v.at)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-body-sm text-(--color-text-secondary)">{v.note}</p>
                    <details className="mt-1">
                      <summary className="cursor-pointer text-body-sm text-(--color-text-clickable)">{steps.length} steps</summary>
                      <ol className="mt-1 list-decimal pl-5 text-body-sm text-(--color-text-secondary)">
                        {steps.map((s) => (
                          <li key={s.name}>{s.displayName}</li>
                        ))}
                      </ol>
                    </details>
                    {!isDraft && canRestore && (
                      <div className="mt-2 flex items-center gap-2">
                        {confirm === v.n ? (
                          <>
                            <span className="flex-1 text-body-sm text-(--color-text-secondary)">Replace your draft with this? What runs now stays until you publish.</span>
                            <button type="button" onClick={() => setConfirm(null)} className="rounded-small px-2 py-1 text-body-sm text-(--color-text-secondary) hover:bg-(--color-neutral-lightest)">
                              Cancel
                            </button>
                            <button type="button" disabled={busy !== null} onClick={() => void restore(v.n)} className={cn("rounded-small bg-(--color-text-primary) px-2 py-1 text-body-sm text-(--color-text-inverse-primary)", busy === v.n && "opacity-60")}>
                              {busy === v.n ? "Restoring…" : "Restore"}
                            </button>
                          </>
                        ) : (
                          <button type="button" onClick={() => setConfirm(v.n)} className="rounded-small px-2 py-1 text-body-sm text-(--color-text-clickable) hover:bg-(--color-neutral-lightest)">
                            Restore this version
                          </button>
                        )}
                      </div>
                    )}
                    {isDraft && !isLive && <p className="mt-1 text-body-sm text-(--color-text-tertiary)">Your draft is this version. Publish to run it.</p>}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}
