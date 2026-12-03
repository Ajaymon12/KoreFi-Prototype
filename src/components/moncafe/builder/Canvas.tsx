"use client";
// The flow canvas, after Activepieces' builder: a dotted board with the steps top to bottom (the trigger first,
// under its "Trigger" tab), a "+" on every connector to add a step there, "End" after the last, an "Incomplete"
// badge on steps missing required settings, and zoom / pan with the floating toolbar at the bottom.
// Viewing a run, each node shows how its step went.
import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, CircleAlert, Copy, Hand, Maximize, Minus, MousePointer2, Plus, RefreshCw, Trash2, X, Zap } from "lucide-react";
import { cn } from "@/lib/utils";
import { missing, opOf, pieceOf, type Step, type StepRun } from "@/lib/moncafe/pieces";
import { AP, PieceLogo } from "./ui";

const NODE_W = 290;

type Props = {
  steps: Step[];
  selected: number | null;
  onSelect: (i: number) => void;
  onAdd: (after: number, anchor: DOMRect) => void;
  onReplace: (i: number, anchor: DOMRect) => void;
  onDuplicate: (i: number) => void;
  onDelete: (i: number) => void;
  /** Viewing a run: each step's result. */
  run?: StepRun[] | null;
  readOnly?: boolean;
  top?: React.ReactNode;
};

export function Canvas({ steps, selected, onSelect, onAdd, onReplace, onDuplicate, onDelete, run, readOnly, top }: Props) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [grab, setGrab] = useState(false);
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const board = useRef<HTMLDivElement>(null);
  const incomplete = steps.filter((s, i) => missing(s, i === 0).length).length;

  // Ctrl/⌘ + wheel zooms, plain wheel scrolls the board.
  useEffect(() => {
    const el = board.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) setZoom((z) => Math.min(1.6, Math.max(0.4, z - e.deltaY * 0.002)));
      else setPan((p) => ({ x: p.x - e.deltaX, y: p.y - e.deltaY }));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <div
      ref={board}
      className={cn("relative h-full w-full overflow-hidden bg-[#FAFAFA] [background-image:radial-gradient(#D4D4D8_1px,transparent_1px)] [background-size:20px_20px]", grab ? "cursor-grab active:cursor-grabbing" : "")}
      onPointerDown={(e) => {
        if (e.target !== e.currentTarget && !grab) return;
        drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => drag.current && setPan({ x: drag.current.px + e.clientX - drag.current.x, y: drag.current.py + e.clientY - drag.current.y })}
      onPointerUp={() => (drag.current = null)}
    >
      {top}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-center pt-[110px]" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transformOrigin: "50% 0" }}>
        <ol className="pointer-events-auto flex flex-col items-center" style={{ width: NODE_W }}>
          {incomplete > 0 && !run && (
            <li className="mb-6 rounded-medium border px-2.5 py-1 text-body-md font-medium" style={{ background: AP.amberBg, borderColor: AP.amberBorder, color: AP.amberText }}>
              Complete {incomplete} step{incomplete > 1 ? "s" : ""}
            </li>
          )}
          {steps.map((s, i) => (
            <li key={`${s.name}-${i}`} className="flex w-full flex-col items-center">
              <StepNode step={s} index={i} selected={selected === i} result={run?.find((r) => r.name === s.name)} running={!!run} readOnly={readOnly} onSelect={() => onSelect(i)} onReplace={(r) => onReplace(i, r)} onDuplicate={() => onDuplicate(i)} onDelete={() => onDelete(i)} />
              <Connector onAdd={readOnly ? undefined : (r) => onAdd(i, r)} badge={!run && steps[i + 1] && missing(steps[i + 1]).length ? "Incomplete" : null} />
            </li>
          ))}
          <li className="rounded-medium bg-(--color-neutral-light) px-2.5 py-1 text-body-md text-(--color-text-secondary)">End</li>
        </ol>
      </div>

      {/* floating toolbar */}
      <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-large border border-(--color-border-default) bg-white p-1.5 shadow-[0_4px_16px_rgb(0_0_0/0.08)]">
        <ToolButton label="Zoom in" onClick={() => setZoom((z) => Math.min(1.6, z + 0.1))}>
          <Plus className="size-4" />
        </ToolButton>
        <ToolButton label="Zoom out" onClick={() => setZoom((z) => Math.max(0.4, z - 0.1))}>
          <Minus className="size-4" />
        </ToolButton>
        <ToolButton label="Fit to view" onClick={() => (setZoom(1), setPan({ x: 0, y: 0 }))}>
          <Maximize className="size-4" />
        </ToolButton>
        <span className="mx-1 h-5 w-px bg-(--color-border-default)" />
        <ToolButton label="Grab mode" on={grab} onClick={() => setGrab(true)}>
          <Hand className="size-4" />
        </ToolButton>
        <ToolButton label="Select mode" on={!grab} onClick={() => setGrab(false)}>
          <MousePointer2 className="size-4" />
        </ToolButton>
        <span className="ml-1 w-10 text-center text-body-sm tabular-nums text-(--color-text-secondary)">{Math.round(zoom * 100)}%</span>
      </div>
    </div>
  );
}

function ToolButton({ label, on, onClick, children }: { label: string; on?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className={cn("grid size-8 place-items-center rounded-medium outline-none focus-visible:outline-2", on ? "text-white" : "text-(--color-text-primary) hover:bg-(--color-neutral-lightest)")} style={on ? { background: AP.primary } : undefined}>
      {children}
    </button>
  );
}

function StepNode({ step, index, selected, result, running, readOnly, onSelect, onReplace, onDuplicate, onDelete }: { step: Step; index: number; selected: boolean; result?: StepRun; running: boolean; readOnly?: boolean; onSelect: () => void; onReplace: (r: DOMRect) => void; onDuplicate: () => void; onDelete: () => void }) {
  const [menu, setMenu] = useState(false);
  const isTrigger = index === 0;
  const op = opOf(step.piece, step.op, isTrigger);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setMenu(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menu]);

  return (
    <div ref={ref} className="relative w-full">
      {isTrigger && (
        <span className="absolute -top-[25px] left-0 inline-flex h-[26px] items-center gap-1 rounded-t-medium border border-b-0 bg-white px-2 text-body-sm" style={{ borderColor: selected ? AP.primary : "var(--color-border-default)", color: selected ? AP.primary : "var(--color-text-secondary)" }}>
          <Zap className="size-3" aria-hidden />
          Trigger
        </span>
      )}
      <div
        role="button"
        tabIndex={0}
        aria-pressed={selected}
        onClick={onSelect}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onSelect())}
        className={cn("flex h-[74px] w-full cursor-pointer items-center gap-3 border bg-white px-4 text-left outline-none transition-shadow hover:shadow-[0_2px_8px_rgb(0_0_0/0.06)] focus-visible:shadow-[0_0_0_3px_rgba(110,65,226,0.25)]", isTrigger ? "rounded-b-large rounded-tr-large" : "rounded-large")}
        style={{ borderColor: selected ? AP.primary : "var(--color-border-default)" }}
      >
        <PieceLogo piece={step.piece} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[16px] leading-6 text-(--color-text-primary)">
            {index + 1}. {step.displayName}
          </span>
          <span className="block truncate text-body-md text-(--color-text-secondary)">{pieceOf(step.piece)?.title ?? step.piece}{!op && " · missing"}</span>
        </span>
        {!readOnly && (
          <button
            type="button"
            aria-label={`${step.displayName} options`}
            onClick={(e) => {
              e.stopPropagation();
              setMenu((m) => !m);
            }}
            className="grid size-7 place-items-center rounded-medium text-(--color-text-secondary) hover:bg-(--color-neutral-lightest)"
          >
            <ChevronDown className="size-4" />
          </button>
        )}
      </div>

      {running && result && (
        <span className={cn("absolute -top-2.5 -right-2.5 grid size-6 place-items-center rounded-circle text-white shadow-sm", result.status === "succeeded" ? "bg-[#16A34A]" : result.status === "failed" ? "bg-[#DC2626]" : "bg-(--color-border-darker)")} title={result.status === "skipped" ? "Skipped" : `${result.status} · ${result.ms} ms`}>
          {result.status === "succeeded" ? <Check className="size-3.5" /> : result.status === "failed" ? <X className="size-3.5" /> : <Minus className="size-3.5" />}
        </span>
      )}

      {menu && (
        <div role="menu" className="absolute top-[78px] right-0 z-20 w-48 rounded-large border border-(--color-border-default) bg-white p-1 shadow-[0_8px_24px_rgb(0_0_0/0.12)]">
          <MenuItem
            icon={<RefreshCw className="size-4" />}
            onClick={() => {
              setMenu(false);
              onReplace(ref.current!.getBoundingClientRect());
            }}
          >
            Replace
          </MenuItem>
          {!isTrigger && (
            <>
              <MenuItem icon={<Copy className="size-4" />} onClick={() => (setMenu(false), onDuplicate())}>
                Duplicate
              </MenuItem>
              <MenuItem danger icon={<Trash2 className="size-4" />} onClick={() => (setMenu(false), onDelete())}>
                Delete
              </MenuItem>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function MenuItem({ icon, danger, onClick, children }: { icon: React.ReactNode; danger?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" role="menuitem" onClick={onClick} className={cn("flex w-full items-center gap-2 rounded-medium px-2.5 py-1.5 text-left text-body-md hover:bg-(--color-neutral-lightest)", danger ? "text-(--color-text-danger)" : "text-(--color-text-primary)")}>
      {icon}
      {children}
    </button>
  );
}

function Connector({ onAdd, badge }: { onAdd?: (r: DOMRect) => void; badge: string | null }) {
  return (
    <div className="relative flex h-[76px] flex-col items-center">
      <span className="h-[26px] w-px bg-[#D4D4D8]" />
      {onAdd ? (
        <button type="button" aria-label="Add step" onClick={(e) => onAdd(e.currentTarget.getBoundingClientRect())} className="grid size-[22px] place-items-center rounded-small border border-[#D4D4D8] bg-white text-(--color-text-primary) transition-colors hover:border-[#6E41E2] hover:bg-[#6E41E2] hover:text-white">
          <Plus className="size-3.5" />
        </button>
      ) : (
        <span className="h-[22px] w-px bg-[#D4D4D8]" />
      )}
      <span className="h-[20px] w-px bg-[#D4D4D8]" />
      {/* arrowhead */}
      <span className="-mt-[6px] size-0 border-x-[5px] border-t-[6px] border-x-transparent border-t-[#D4D4D8]" />
      {badge && (
        <span className="absolute top-[14px] left-[calc(50%+22px)] inline-flex items-center gap-1 rounded-medium border px-2 py-0.5 text-body-sm whitespace-nowrap" style={{ background: AP.amberBg, borderColor: AP.amberBorder, color: AP.amberText }}>
          <CircleAlert className="size-3.5" />
          {badge}
        </span>
      )}
    </div>
  );
}
