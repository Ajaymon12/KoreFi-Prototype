"use client";
// The agent's canvas, after ElevenLabs Flows (Mobbin), in KoreFi's components and tokens:
//  - an infinite dotted board you can pan (drag the background, or Hand mode) and zoom (⌘/Ctrl + wheel, or the
//    zoom menu top right);
//  - each step is a node you can drag: its type above it ("Google Sheets · Read rows"), then a card that shows
//    what the step last made (rows as a small table, the P&L's figures, the AI's text, the Telegram message as a
//    chat bubble), with its own Run button; under the card, a bar with its key setting, Settings, Duplicate, Remove;
//  - steps are laid out by what they need (lib/moncafe/graph.ts): steps that run at the same time (several sheet
//    reads; dashboard + Telegram + …) share a column, and curved connectors fan out and back in, port to port, in the
//    colour of the step's kind. A column of 3 or more shows its nodes compact (one line each) until one is selected;
//  - curved connectors join each step to what it uses;
//  - a floating toolbar at the bottom adds a step of a kind after the selected one (or at the end).
// Node positions you drag are kept with the agent (state.layout, via onLayout), so it looks the same on every device;
// what runs when is decided by the data each step uses, so moving a node never changes what the agent does.
// Stages: steps that share a `group` ("Build the schedule"), one after another, fold into one card listing them, so a
// long agent reads as a few stages; clicking it opens the stage's steps (and a "Fold" chip closes it again). Each
// card also shows the step's purpose line (`description`).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CalendarClock, Check, ChevronDown, CircleAlert, Clock, Copy, Globe, Hand, Hourglass, LayoutGrid, Loader, Mail, Maximize, MessageCircle, MessageSquare, Minus, MousePointer2, Phone, Smartphone, Play, Plus, Send, Settings2, Sheet, Sparkles, Split, Trash2, UserCheck } from "lucide-react";
import { accessOf } from "@/lib/moncafe/access";
import { cn } from "@/lib/utils";
import { appName } from "@/lib/moncafe/knowledge";
import { opFor, pieceFor, piecesFor } from "@/lib/moncafe/customer";
import { usePlace } from "../place";
import { checkWords, missing, onlyIf, thresholdText, opOf, standInOf, type Op, type Piece, type Step, type StepRun } from "@/lib/moncafe/pieces";
import { dependsOn, drawnDeps, levels } from "@/lib/moncafe/graph";
import { useTimezone } from "@/lib/moncafe/client";
import { tzName } from "@/lib/moncafe/time";
import { PieceLogo, StandInNote, StandInTag } from "./ui";
import { humanize } from "./Readable";
import { WhoTag } from "./FollowUps";

const W = 320;
const GAP = 150;
const VGAP = 36;
/** Port height from the node's top: the label line (26 px) plus half the card's header (26 px). */
const PORT_Y = 52;
const LABEL_H = 26;

/** Each kind of step has its own hue: on its ports, its connector and its label. */
export const HUE: Record<string, string> = {
  schedule: "#7C3AED",
  "telegram-bot": "#229ED9",
  "google-sheets": "#16A34A",
  korefi: "var(--color-primary)",
  ai: "#2563EB",
  http: "#0F766E",
  whatsapp: "#25D366",
  phone: "#DB2777",
  "mobile-app": "var(--color-primary)",
  scheduling: "#334155",
  wait: "#64748B",
  gmail: "#EA4335",
  approval: "#B45309",
};
const KIND_ICON: Record<string, typeof Sheet> = { schedule: CalendarClock, "telegram-bot": MessageCircle, "google-sheets": Sheet, korefi: Sparkles, ai: Sparkles, http: Globe, whatsapp: MessageSquare, phone: Phone, "mobile-app": Smartphone, scheduling: CalendarClock, wait: Hourglass, gmail: Mail, approval: UserCheck };

type Pos = Record<string, { x: number; y: number }>;
export type NodeState = { output?: unknown; error?: string; status?: StepRun["status"]; ms?: number; note?: string };

type Props = {
  storageKey: string;
  steps: Step[];
  selected: number | null;
  onSelect: (i: number | null) => void;
  onOpenSettings: (i: number) => void;
  onAddOp: (after: number, piece: Piece, op: Op) => void;
  onPickAt: (after: number, anchor: DOMRect) => void;
  onDuplicate: (i: number) => void;
  onDelete: (i: number) => void;
  onRun: (i: number) => void;
  runningStep: number | null;
  nodes: Record<string, NodeState>;
  readOnly?: boolean;
  top?: React.ReactNode;
  /** What isn't a step but follows the last one, drawn from its port (FollowUps). It draws its own connectors. */
  after?: React.ReactNode;
  /** Steps that send to someone and still need the owner's approval (lib/moncafe/access). */
  pending?: Set<string>;
  /** Saved node positions (state.layout); without onLayout they're kept in this browser instead. */
  layout?: Pos;
  onLayout?: (p: Pos) => void;
};

/** What the canvas draws: steps, with each folded stage as one item. `real`: the step's index in the flow (for a
 *  stage, its last step's, so "add after" lands after the stage). */
type Item = { step: Step; real: number; members?: number[] };

export function buildView(all: Step[], open: Set<string>, selected: number | null) {
  // A stage folds only when its steps sit one after another (and it isn't the trigger).
  const byGroup = new Map<string, number[]>();
  all.forEach((s, i) => i > 0 && s.group && byGroup.set(s.group, [...(byGroup.get(s.group) ?? []), i]));
  const stages = [...byGroup].filter(([, m]) => m.length > 1 && m.every((x, k) => k === 0 || x === m[k - 1] + 1));
  const folded = new Map<number, string>();
  const openStages: { title: string; members: number[] }[] = [];
  for (const [g, m] of stages) {
    if (open.has(g) || (selected !== null && m.includes(selected))) openStages.push({ title: g, members: m });
    else m.forEach((i) => folded.set(i, g));
  }
  const items: Item[] = [];
  all.forEach((s, i) => {
    const g = folded.get(i);
    if (g === undefined) return items.push({ step: s, real: i });
    const m = byGroup.get(g)!;
    if (i === m[0]) items.push({ step: { name: `group:${g}`, displayName: g, piece: all[m[0]].piece, op: "__stage", input: {} }, real: m[m.length - 1], members: m });
  });
  // Dependencies between what's drawn: a folded stage needs what its steps need, and is needed by what needs them.
  const real = dependsOn(all);
  const nameOf = (n: string) => {
    const i = all.findIndex((s) => s.name === n);
    return folded.has(i) ? `group:${folded.get(i)}` : n;
  };
  const deps = items.map((it) => [...new Set((it.members ?? [it.real]).flatMap((m) => real[m]).map(nameOf))].filter((d) => d !== it.step.name));
  return { items, deps, openStages };
}


export function Canvas({ storageKey, steps: all, selected, onSelect, onOpenSettings, onAddOp, onPickAt, onDuplicate, onDelete, onRun, runningStep, nodes, readOnly, top, after, pending, layout, onLayout }: Props) {
  const { customer } = usePlace();
  const [openStages, setOpenStages] = useState<Set<string>>(() => new Set());
  const view = useMemo(() => buildView(all, openStages, selected), [all, openStages, selected]);
  const steps = useMemo(() => view.items.map((v) => v.step), [view]);
  const vSelected = selected === null ? null : view.items.findIndex((v) => !v.members && v.real === selected);
  const [zoom, setZoom] = useState(0.85);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [hand, setHand] = useState(false);
  const [zoomMenu, setZoomMenu] = useState(false);
  const [pos, setPos] = useState<Pos>(() => {
    if (layout) return layout;
    try {
      return JSON.parse(localStorage.getItem(storageKey) ?? "{}") as Pos;
    } catch {
      return {};
    }
  });
  const board = useRef<HTMLDivElement>(null);
  const afterEl = useRef<HTMLDivElement>(null);
  const drag = useRef<{ kind: "pan"; x: number; y: number; px: number; py: number } | { kind: "node"; key: string; x: number; y: number; nx: number; ny: number; moved: boolean } | null>(null);

  // Keys by position in the list for the trigger and by name for actions, so renames from fromSteps don't move nodes.
  const keyOf = (s: Step, i: number) => (i === 0 ? "trigger" : s.name);

  // The graph: each step's column, which nodes are compact, and where each sits when you haven't moved it.
  const [heights, setHeights] = useState<Record<string, number>>({});
  const graph = useMemo(() => {
    const deps = view.deps;
    const lv = levels(steps, deps);
    const cols: number[][] = [];
    lv.forEach((l, i) => (cols[l] ??= []).push(i));
    return { lv, drawn: drawnDeps(steps, deps, lv), cols: cols.filter(Boolean) };
  }, [steps, view]);
  const compact = useCallback((i: number) => i !== vSelected && !view.items[i]?.members && (graph.cols.find((c) => c.includes(i))?.length ?? 0) >= 3, [graph, vSelected, view]);
  const autoPos = useMemo(() => {
    const h = (i: number) => heights[keyOf(steps[i], i)] ?? (compact(i) ? 118 : 420);
    const colH = graph.cols.map((c) => c.reduce((n, i) => n + h(i), 0) + VGAP * (c.length - 1));
    const mid = 90 + Math.max(...colH, 0) / 2;
    const out: Record<string, { x: number; y: number }> = {};
    graph.cols.forEach((c, ci) => {
      let y = mid - colH[ci] / 2;
      for (const i of c) {
        out[keyOf(steps[i], i)] = { x: 80 + ci * (W + GAP), y: Math.round(y) };
        y += h(i) + VGAP;
      }
    });
    return out;
  }, [graph, steps, heights, compact]);
  const at = useCallback((s: Step, i: number) => pos[keyOf(s, i)] ?? autoPos[keyOf(s, i)] ?? { x: 80, y: 90 }, [pos, autoPos]);

  // Measure each node so a column stacks without overlaps, whatever each card ends up showing.
  const layer = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = layer.current;
    if (!el) return;
    const measure = () => {
      const next: Record<string, number> = {};
      el.querySelectorAll<HTMLElement>("[data-node]").forEach((n) => (next[n.dataset.node!] = n.offsetHeight));
      setHeights((h) => (Object.keys(next).every((k) => h[k] === next[k]) && Object.keys(h).length === Object.keys(next).length ? h : next));
    };
    measure(); // Before the first paint, so nodes don't jump as the canvas opens.
    const ro = new ResizeObserver(measure);
    el.querySelectorAll<HTMLElement>("[data-node]").forEach((n) => ro.observe(n));
    return () => ro.disconnect();
  }, [steps, selected]);

  // Positions: with the agent (debounced) when the builder saves them, else in this browser.
  const savedPos = useRef(pos);
  const unsaved = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (savedPos.current === pos) return;
    savedPos.current = pos;
    if (!onLayout) return localStorage.setItem(storageKey, JSON.stringify(pos));
    unsaved.current = () => onLayout(pos);
    const t = setTimeout(() => {
      unsaved.current = null;
      onLayout(pos);
    }, 800);
    return () => clearTimeout(t);
  }, [pos, storageKey, onLayout]);
  // Leaving straight after moving one saves it now.
  useEffect(() => () => unsaved.current?.(), []);

  // ⌘/Ctrl + wheel zooms toward the pointer; plain wheel pans.
  useEffect(() => {
    const el = board.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const r = el.getBoundingClientRect();
        const mx = e.clientX - r.left;
        const my = e.clientY - r.top;
        setZoom((z) => {
          const nz = Math.min(1.5, Math.max(0.3, z * (1 - e.deltaY * 0.0025)));
          setPan((p) => ({ x: mx - ((mx - p.x) * nz) / z, y: my - ((my - p.y) * nz) / z }));
          return nz;
        });
      } else setPan((p) => ({ x: p.x - e.deltaX, y: p.y - e.deltaY }));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const fit = useCallback(() => {
    const el = board.current;
    if (!el || !steps.length) return;
    const ps = steps.map((s, i) => at(s, i));
    const minX = Math.min(...ps.map((p) => p.x));
    let maxX = Math.max(...ps.map((p) => p.x)) + W;
    let minY = Math.min(...ps.map((p) => p.y));
    let maxY = Math.max(...ps.map((p) => p.y)) + 420;
    // The follow-ups, as laid out (unscaled), from the step furthest right.
    const tail = afterEl.current?.firstElementChild as HTMLElement | null;
    if (tail) {
      const end = ps.reduce((a, b) => (b.x > a.x ? b : a));
      const top = end.y + PORT_Y + tail.offsetTop;
      maxX = Math.max(maxX, end.x + W + tail.offsetWidth);
      minY = Math.min(minY, top);
      maxY = Math.max(maxY, top + tail.offsetHeight);
    }
    const r = el.getBoundingClientRect();
    const z = Math.min(1, Math.max(0.3, Math.min((r.width - 80) / (maxX - minX), (r.height - 160) / (maxY - minY))));
    setZoom(z);
    setPan({ x: (r.width - (maxX - minX) * z) / 2 - minX * z, y: 70 - minY * z });
  }, [steps, at]);
  // Open at a readable size on the first steps (as ElevenLabs Flows does); pan or "Fit to screen" for the rest.
  const placed = useRef(false);
  useLayoutEffect(() => {
    if (placed.current || !steps.length || !Object.keys(heights).length) return;
    placed.current = true;
    const ps = steps.map((s, i) => at(s, i));
    setPan({ x: 48 - Math.min(...ps.map((p) => p.x)) * 0.85, y: 70 - Math.min(...ps.map((p) => p.y)) * 0.85 });
  }, [steps, at, heights]);

  const onPointerDown = (e: React.PointerEvent) => {
    const t = e.target as HTMLElement;
    // Buttons, links and the floating toolbars keep their own clicks: capturing the pointer would swallow them.
    if (t.closest("button, a, input, select, textarea, [data-nodrag], [role=menu]")) return;
    const nodeEl = t.closest<HTMLElement>("[data-node]");
    if (nodeEl && !hand) {
      const key = nodeEl.dataset.node!;
      const i = Number(nodeEl.dataset.index);
      const p = at(steps[i], i);
      drag.current = { kind: "node", key, x: e.clientX, y: e.clientY, nx: p.x, ny: p.y, moved: false };
    } else {
      if (!nodeEl) onSelect(null);
      drag.current = { kind: "pan", x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
    }
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (d.kind === "pan") setPan({ x: d.px + e.clientX - d.x, y: d.py + e.clientY - d.y });
    else {
      const dx = (e.clientX - d.x) / zoom;
      const dy = (e.clientY - d.y) / zoom;
      if (!d.moved && Math.hypot(dx, dy) < 3) return;
      d.moved = true;
      setPos((p) => ({ ...p, [d.key]: { x: Math.round(d.nx + dx), y: Math.round(d.ny + dy) } }));
    }
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.kind === "node" && !d.moved) {
      const i = steps.findIndex((s, j) => keyOf(s, j) === d.key);
      const it = view.items[i];
      // A folded stage opens; a step opens its settings.
      if (it?.members) setOpenStages((o) => new Set(o).add(it.step.displayName));
      else if (it) onSelect(it.real);
    }
  };

  const idx = useMemo(() => new Map(steps.map((s, i) => [s.name, i])), [steps]);
  const edges = useMemo(
    () =>
      steps.flatMap((s, i) =>
        graph.drawn[i].map((d) => {
          const j = idx.get(d) ?? 0;
          const a = at(steps[j], j);
          const b = at(s, i);
          const x1 = a.x + W;
          const y1 = a.y + PORT_Y;
          const x2 = b.x;
          const y2 = b.y + PORT_Y;
          const c = Math.max(60, Math.abs(x2 - x1) / 2);
          return { key: `${d}-${s.name}`, d: `M ${x1} ${y1} C ${x1 + c} ${y1}, ${x2 - c} ${y2}, ${x2} ${y2}`, hue: HUE[view.items[j]?.members ? all[view.items[j].real].piece : steps[j].piece] ?? "var(--color-border-darker)", mid: { x: (x1 + x2) / 2, y: (y1 + y2) / 2 }, after: view.items[j]?.real ?? j };
        }),
      ),
    [steps, graph, idx, at, view, all],
  );
  const hasOut = useMemo(() => new Set(graph.drawn.flat()), [graph]);
  // "Runs at the same time" over each column with more than one node (when its nodes haven't been moved apart).
  const groups = graph.cols
    .map((c) => ({ c, top: Math.min(...c.map((i) => at(steps[i], i).y)), x: at(steps[c[0]], c[0]).x }))
    .filter((g) => g.c.length > 1);
  const addAfter = selected ?? all.length - 1;
  // Joined to the step furthest right.
  const end = after && steps.length ? steps.map((s, i) => at(s, i)).reduce((a, b) => (b.x > a.x ? b : a)) : null;

  return (
    <div
      ref={board}
      className={cn("relative h-full w-full touch-none overflow-hidden bg-(--color-background-primary) [background-image:radial-gradient(var(--color-border-darker)_1px,transparent_1px)] select-none", hand ? "cursor-grab active:cursor-grabbing" : "")}
      style={{ backgroundSize: `${20 * zoom}px ${20 * zoom}px`, backgroundPosition: `${pan.x}px ${pan.y}px` }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
    >
      <div ref={layer} className="absolute top-0 left-0 origin-top-left" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}>
        {groups.map((g) => (
          <span key={`g-${g.c[0]}`} className="absolute inline-flex items-center gap-1.5 rounded-circle border border-(--color-border-default) bg-(--color-background-secondary) px-2.5 py-0.5 text-body-sm whitespace-nowrap text-(--color-text-secondary)" style={{ left: g.x, top: g.top - 40 }}>
            <span aria-hidden className="size-1.5 rounded-circle bg-(--color-primary)" />
            {g.c.every((i) => steps[i].piece === "google-sheets") ? `${g.c.length} sheets, read at the same time` : `${g.c.length} steps at the same time`}
          </span>
        ))}
        <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width="1" height="1" aria-hidden>
          {edges.map((e) => (
            <path key={e.key} d={e.d} fill="none" stroke={e.hue} strokeOpacity={0.55} strokeWidth={2} />
          ))}
        </svg>
        {!readOnly &&
          edges.map((e) => (
            <button
              key={`add-${e.key}`}
              type="button"
              aria-label="Add a step here"
              title="Add a step here"
              onClick={(ev) => onPickAt(e.after, ev.currentTarget.getBoundingClientRect())}
              className="absolute grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-circle border border-(--color-border-default) bg-(--color-background-secondary) text-(--color-text-secondary) opacity-0 shadow-sm transition-opacity hover:border-(--color-primary) hover:text-(--color-primary) focus-visible:opacity-100 [@media(hover:hover)]:hover:opacity-100"
              style={{ left: e.mid.x, top: e.mid.y }}
            >
              <Plus className="size-3.5" />
            </button>
          ))}
        {view.openStages.map((g) => {
          const vi = view.items.findIndex((v) => v.real === g.members[0] && !v.members);
          if (vi < 0) return null;
          const p = at(steps[vi], vi);
          return (
            <button
              key={`stage-${g.title}`}
              type="button"
              title="Fold this stage into one card"
              onClick={() => {
                setOpenStages((o) => {
                  const n = new Set(o);
                  n.delete(g.title);
                  return n;
                });
                if (selected !== null && g.members.includes(selected)) onSelect(null);
              }}
              className="absolute inline-flex items-center gap-1.5 rounded-circle border border-(--color-primary) bg-(--color-background-secondary) px-2.5 py-0.5 text-body-sm font-medium whitespace-nowrap text-(--color-text-primary) hover:bg-(--color-neutral-lightest)"
              style={{ left: p.x, top: p.y - 76 }}
            >
              <ChevronDown className="size-3.5 text-(--color-primary)" aria-hidden />
              {g.title} · {g.members.length} steps · Fold
            </button>
          );
        })}
        {view.items.map((it, i) => {
          const s = it.step;
          const p = at(s, i);
          const r = it.real;
          return (
            <div key={`${keyOf(s, i)}`} data-node={keyOf(s, i)} data-index={i} className="absolute" style={{ left: p.x, top: p.y, width: W }}>
              {it.members ? (
                <StageNode title={s.displayName} members={it.members.map((m) => ({ step: all[m], index: m, state: nodes[all[m].name], pending: !readOnly && !!pending?.has(all[m].name) }))} last={!hasOut.has(s.name)} />
              ) : (
                <Node step={s} index={r} last={!hasOut.has(s.name)} compact={compact(i)} selected={selected === r} state={nodes[s.name]} running={runningStep === r} readOnly={readOnly} needsApproval={!readOnly && !!pending?.has(s.name)} onRun={() => onRun(r)} onSettings={() => onOpenSettings(r)} onDuplicate={() => onDuplicate(r)} onDelete={() => onDelete(r)} />
              )}
            </div>
          );
        })}
        {end && (
          <div ref={afterEl} className="absolute" style={{ left: end.x + W, top: end.y + PORT_Y }}>
            {after}
          </div>
        )}
      </div>

      {top && <div className="pointer-events-none absolute inset-x-0 top-3 z-10 flex justify-center px-4 [&>*]:pointer-events-auto">{top}</div>}

      {/* Zoom, top right */}
      <div className="absolute top-3 right-3 z-10" data-nodrag>
        <button type="button" aria-label={`Zoom, ${Math.round(zoom * 100)}%`} onClick={() => setZoomMenu((m) => !m)} aria-expanded={zoomMenu} className="flex h-9 items-center gap-1 rounded-large border border-(--color-border-default) bg-(--color-background-secondary) px-3 text-body-sm tabular-nums text-(--color-text-primary) shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
          {Math.round(zoom * 100)}% <ChevronDown className="size-3.5 text-(--color-text-secondary)" />
        </button>
        {zoomMenu && (
          <div role="menu" className="absolute top-11 right-0 w-40 rounded-large border border-(--color-border-default) bg-(--color-background-secondary) p-1 shadow-[0_8px_24px_rgb(0_0_0/0.12)]" onMouseLeave={() => setZoomMenu(false)}>
            <MenuRow icon={<Plus className="size-4" />} onClick={() => setZoom((z) => Math.min(1.5, z + 0.1))}>
              Zoom in
            </MenuRow>
            <MenuRow icon={<Minus className="size-4" />} onClick={() => setZoom((z) => Math.max(0.3, z - 0.1))}>
              Zoom out
            </MenuRow>
            <MenuRow icon={<Maximize className="size-4" />} onClick={() => (fit(), setZoomMenu(false))}>
              Fit to screen
            </MenuRow>
            <MenuRow icon={<LayoutGrid className="size-4" />} onClick={() => (setPos({}), setTimeout(fit), setZoomMenu(false))}>
              Tidy up
            </MenuRow>
          </div>
        )}
      </div>

      {/* Toolbar, bottom centre: Select / Hand, then add a step of each kind */}
      <div className="absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2" data-nodrag>
        <div className="flex items-center gap-0.5 rounded-large border border-(--color-border-default) bg-(--color-background-secondary) p-1 shadow-[0_4px_16px_rgb(0_0_0/0.08)]">
          <Tool label="Select" on={!hand} onClick={() => setHand(false)}>
            <MousePointer2 className="size-4" />
          </Tool>
          <Tool label="Move the canvas" on={hand} onClick={() => setHand(true)}>
            <Hand className="size-4" />
          </Tool>
        </div>
        {!readOnly && (
          <div className="flex items-center gap-0.5 rounded-large border border-(--color-border-default) bg-(--color-background-secondary) p-1 shadow-[0_4px_16px_rgb(0_0_0/0.08)]">
            {piecesFor(customer).filter((p) => p.actions.length).map((p) => {
              const Icon = KIND_ICON[p.name] ?? Sparkles;
              return (
                <Tool key={p.name} label={`Add ${p.title}: ${p.actions[0].title}`} onClick={() => onAddOp(addAfter, p, p.actions[0])}>
                  <Icon className="size-4" style={{ color: HUE[p.name] }} />
                </Tool>
              );
            })}
            <span className="mx-0.5 h-5 w-px bg-(--color-border-default)" />
            <Tool label="Add any step" onClick={(r) => onPickAt(addAfter, r)}>
              <Plus className="size-4" />
            </Tool>
          </div>
        )}
      </div>
    </div>
  );
}

function Tool({ label, on, onClick, children }: { label: string; on?: boolean; onClick: (r: DOMRect) => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={on} onClick={(e) => onClick(e.currentTarget.getBoundingClientRect())} className={cn("grid size-8 place-items-center rounded-medium outline-none focus-visible:outline-2 focus-visible:outline-(--color-focus-primary)", on ? "bg-(--color-neutral-light) text-(--color-text-primary)" : "text-(--color-text-secondary) hover:bg-(--color-neutral-lightest)")}>
      {children}
    </button>
  );
}

function MenuRow({ icon, danger, onClick, children }: { icon: React.ReactNode; danger?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" role="menuitem" onClick={onClick} className={cn("flex w-full items-center gap-2 rounded-medium px-2.5 py-1.5 text-left text-body-md hover:bg-(--color-neutral-lightest)", danger ? "text-(--color-text-danger)" : "text-(--color-text-primary)")}>
      {icon}
      {children}
    </button>
  );
}

function Port({ piece, side }: { piece: string; side: "in" | "out" }) {
  const Icon = KIND_ICON[piece] ?? Sparkles;
  return (
    <span aria-hidden className={cn("absolute grid size-7 -translate-y-1/2 place-items-center rounded-circle border-2 border-(--color-background-primary)", side === "in" ? "-left-3.5" : "-right-3.5")} style={{ top: PORT_Y - LABEL_H, background: `color-mix(in srgb, ${HUE[piece] ?? "#999"} 16%, white)`, color: HUE[piece] }}>
      <Icon className="size-3.5" />
    </span>
  );
}

// ───────── a node ─────────

function Node({ step, index, last, compact, selected, state, running, readOnly, needsApproval, onRun, onSettings, onDuplicate, onDelete }: { step: Step; index: number; last: boolean; compact: boolean; selected: boolean; state?: NodeState; running: boolean; readOnly?: boolean; needsApproval?: boolean; onRun: () => void; onSettings: () => void; onDuplicate: () => void; onDelete: () => void }) {
  const isTrigger = index === 0;
  const { customer } = usePlace();
  const op = opFor(customer, step.piece, step.op, isTrigger);
  const piece = pieceFor(customer, step.piece);
  const gaps = missing(step, isTrigger).length > 0;
  const hue = HUE[step.piece];
  const toManagers = invites(step);
  const standIn = standInOf(step);
  const sends = accessOf(step).sends;
  return (
    <div className="group/node">
      <div className="mb-1.5 flex h-5 items-center gap-1.5 px-1 text-body-sm">
        <span className="font-medium" style={{ color: hue }}>
          {index + 1}
        </span>
        <span className="text-(--color-text-secondary)">{piece?.title ?? step.piece}</span>
        <span className="ml-auto truncate text-(--color-text-tertiary)">{op?.title}</span>
      </div>

      <div className={cn("relative rounded-[16px] border bg-(--color-background-secondary) shadow-[0_1px_3px_rgb(0_0_0/0.06)] transition-[border-color,box-shadow]", selected ? "border-(--color-text-primary) shadow-[0_4px_20px_rgb(0_0_0/0.10)]" : "border-(--color-border-default) group-hover/node:shadow-[0_4px_14px_rgb(0_0_0/0.07)]")}>
        {!isTrigger && <Port piece={step.piece} side="in" />}
        {!last && <Port piece={step.piece} side="out" />}

        <div className="flex items-center gap-2.5 border-b border-(--color-border-default) px-4 py-3">
          <PieceLogo piece={step.piece} size={28} />
          <span className="min-w-0 flex-1 truncate text-body-md font-medium text-(--color-text-primary)">{step.displayName}</span>
          {standIn && <StandInTag text={standIn.tag} />}
          {toManagers && <WhoTag who="manager" />}
          {step.piece === "phone" && <WhoTag who={/manager/i.test(String(step.input.to ?? "")) ? "manager" : "staff"} />}
          {state?.status && <StatusIcon status={state.status} ms={state.ms} />}
          {compact && !readOnly && (
            <button type="button" aria-label={`Run ${step.displayName}`} title="Run" onClick={onRun} disabled={running} className="grid size-7 shrink-0 place-items-center rounded-medium bg-(--color-text-primary) text-(--color-text-inverse-primary) hover:opacity-90 disabled:opacity-60">
              {running ? <Loader className="size-3.5 animate-spin" /> : <Play className="size-3.5" />}
            </button>
          )}
        </div>

        {step.description && !compact && <p className="border-b border-(--color-border-default) px-4 py-2 text-body-sm leading-5 text-(--color-text-secondary)">{step.description}</p>}
        {ifLine(step) && (
          <p className="flex items-center gap-1.5 border-b border-(--color-border-default) bg-(--color-neutral-lightest) px-4 py-1.5 text-body-sm text-(--color-text-secondary)" title={state?.note}>
            <Split className="size-3.5 shrink-0" style={{ color: HUE.approval }} aria-hidden />
            <span className="truncate">{ifLine(step)}</span>
          </p>
        )}
        {sends && (
          <p className="flex items-center gap-1.5 border-b border-(--color-border-default) px-4 py-1.5 text-body-sm text-(--color-text-secondary)">
            <Send className="size-3.5 shrink-0" aria-hidden />
            <span className="min-w-0 truncate">
              To {sends}
              {String(step.input._approve_by ?? "") && ` · asks ${step.input._approve_by === "owner" ? "you" : String(step.input._approve_by)} first`}
            </span>
            {needsApproval && <span className="ml-auto inline-flex h-5 shrink-0 items-center rounded-small bg-(--color-warning-lightest) px-1.5 text-label-sm font-medium whitespace-nowrap text-(--color-text-warning)">Needs approval</span>}
          </p>
        )}
        {compact ? (
          <p className={cn("truncate px-4 py-2.5 text-body-sm", state?.error ? "text-(--color-text-danger)" : gaps ? "text-(--color-text-warning)" : "text-(--color-text-secondary)")}>{state?.error ?? (gaps ? "Needs a setting" : oneLine(step, state))}</p>
        ) : (
        <>
        {standIn && <StandInNote text={standIn.note} className="mx-4 mt-3" />}
        <div className="max-h-[280px] overflow-hidden px-4 py-3">{state?.error ? <p className="rounded-medium bg-(--color-danger-lightest) p-2.5 text-body-sm text-(--color-text-danger)">{state.error}</p> : <Preview step={step} output={state?.output} />}</div>

        <div className="flex items-center gap-2 px-3 pb-3">
          {gaps ? (
            <button type="button" onClick={onSettings} className="flex items-center gap-1 rounded-small text-body-sm text-(--color-text-warning) hover:underline">
              <CircleAlert className="size-3.5" aria-hidden /> Needs a setting
            </button>
          ) : (
            <span className="text-body-sm text-(--color-text-tertiary)">{state?.status === "skipped" ? state.note ? "Skipped: its check didn't pass" : "Skipped last time" : state?.output !== undefined ? "Latest result" : ""}</span>
          )}
          {!readOnly && (
            <button type="button" onClick={onRun} disabled={running} className="ml-auto flex h-7 items-center gap-1.5 rounded-medium bg-(--color-text-primary) px-2.5 text-body-sm font-medium text-(--color-text-inverse-primary) hover:opacity-90 disabled:opacity-60">
              {running ? <Loader className="size-3.5 animate-spin" /> : <Play className="size-3.5" />}
              {running ? "Running" : "Run"}
            </button>
          )}
        </div>
        </>
        )}
      </div>

      {/* The settings bar under the card */}
      <div className={cn("mt-2", compact ? "hidden" : "")}>
      <div className=" flex items-center gap-1 rounded-large border border-(--color-border-default) bg-(--color-background-secondary) p-1 shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
        <button type="button" onClick={onSettings} className="flex min-w-0 flex-1 items-center gap-1.5 rounded-medium px-2 py-1 text-left text-body-sm text-(--color-text-primary) hover:bg-(--color-neutral-lightest)">
          <span className="truncate">{summary(step, isTrigger)}</span>
          <ChevronDown className="size-3.5 shrink-0 text-(--color-text-tertiary)" />
        </button>
        <BarIcon label="Settings" onClick={onSettings}>
          <Settings2 className="size-4" />
        </BarIcon>
        {!readOnly && !isTrigger && (
          <>
            <BarIcon label="Duplicate" onClick={onDuplicate}>
              <Copy className="size-4" />
            </BarIcon>
            <BarIcon label="Remove" onClick={onDelete}>
              <Trash2 className="size-4" />
            </BarIcon>
          </>
        )}
      </div>
      </div>
    </div>
  );
}

/** A compact node's one line: the gist of what the step last made. */
function oneLine(step: Step, state?: NodeState): string {
  const o = state?.output;
  if (state?.status === "skipped") return state.note ?? "Skipped last time";
  if (o === undefined) return step.piece === "schedule" ? summary(step, true) : "Not run yet. Press Run to try it";
  if (!isObj(o)) return String(o);
  if (Array.isArray(o.rows)) return `${o.rows.length.toLocaleString("en-US")} rows${typeof o.day === "string" ? ` · ${o.day}${typeof o.compareDay === "string" ? ` vs ${o.compareDay}` : ""}` : ""}`;
  if (step.op === "build_schedule" && isObj(o.fmt)) return String(o.fmt.filled);
  if (step.op === "find_leakage" && isObj(o.fmt)) return `Leakage ${(o.fmt as Record<string, string>).leak}`;
  if (step.op === "forecast_labor" && isObj(o.fmt)) return String((o.fmt as Record<string, string>).counts);
  if (step.op === "watch_overtime" && isObj(o.fmt)) return String((o.fmt as Record<string, string>).cost);
  if (step.op === "check_payroll" && isObj(o.fmt)) return `Paid extra: ${(o.fmt as Record<string, string>).overpaid}`;
  // The Auto ordering nodes (server/ordering) each say what they did in fmt.counts; a waiting one, who it waits for.
  if (step.op === "tell_managers") return String(o.text);
  if (isObj(o.fmt) && typeof o.fmt.counts === "string") return o.fmt.counts;
  // Chargebacks charged and won back (server/data); the P&L below has sales and profit. Never print a value a step didn't give.
  if (isObj(o.fmt) && typeof o.fmt.charged === "string" && typeof o.fmt.wonBack === "string") return `${o.fmt.charged} charged · ${o.fmt.wonBack} won back`;
  if (isObj(o.fmt) && typeof o.fmt.sales === "string" && typeof o.fmt.profit === "string") return `${o.fmt.sales} sales · ${o.fmt.profit} profit`;
  if (invites(step)) return "Sent to the managers";
  if (step.piece === "whatsapp") return "Sent by WhatsApp or text";
  if (step.piece === "phone") return "Called";
  if (step.piece === "telegram-bot" && step.op === "send_text_message") return "Sent to Telegram";
  if (step.op === "update_dashboard") return "Dashboard updated";
  if (typeof o.text === "string") return stripHtml(o.text).split("\n").find((l) => l.trim()) ?? "Wrote a reply";
  return "Latest result ready";
}

function BarIcon({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-7 shrink-0 place-items-center rounded-medium text-(--color-text-secondary) hover:bg-(--color-neutral-lightest) hover:text-(--color-text-primary)">
      {children}
    </button>
  );
}

function StatusIcon({ status, ms }: { status: StepRun["status"]; ms?: number }) {
  return (
    <span title={status === "skipped" ? "Skipped" : status === "waiting" ? "Waiting" : `${status === "succeeded" ? "Worked" : "Didn't work"}${ms != null ? ` · ${ms} ms` : ""}`} className={cn("grid size-5 shrink-0 place-items-center rounded-circle", status === "succeeded" ? "bg-(--color-success-lightest) text-(--color-text-success)" : status === "failed" ? "bg-(--color-danger-lightest) text-(--color-text-danger)" : status === "waiting" ? "bg-(--color-warning-lightest) text-(--color-warning-darkest)" : "bg-(--color-neutral-lightest) text-(--color-text-tertiary)")}>
      {status === "succeeded" ? <Check className="size-3" /> : status === "failed" ? <CircleAlert className="size-3" /> : status === "waiting" ? <Clock className="size-3 animate-pulse" /> : <Minus className="size-3" />}
    </span>
  );
}

const clock = (h: unknown, m: unknown) => {
  const hh = Number(h ?? 8);
  return `${hh % 12 || 12}:${String(Number(m ?? 0)).padStart(2, "0")} ${hh < 12 ? "AM" : "PM"}`;
};
const DAYS = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];

/** The Schedule agent's message with the "Invite staff" button: it goes to the managers, not the staff. */
const invites = (s: Step) => ((s.piece === "telegram-bot" && s.op === "send_text_message") || (s.piece === "whatsapp" && s.op === "send_message")) && !!s.input.invite_week;

/** Update Dashboard's dashboards, by the step's value (the dashboard's id without "dash-"). */
const DASH_NAME: Record<string, string> = { chargebacks: "Chargebacks", pnl: "Daily P&L", schedule: "Staff schedule", leakage: "Labor leakage", forecast: "Labor forecast", payroll: "Payroll check" };

/** The one setting worth seeing without opening the step. */
/** Card text never shows {{step_N['key']}}: data from an earlier step reads as words. */
const REF_WORDS: Record<string, string> = { no_reply: "whoever didn't reply", manager: "the manager", staff: "the staff", answer: "the answer" };

/** “Only if the answer is “Approve””: a step's check, on its card. */
/** A folded stage: its name, its steps in order (number, name, how each last went), and "Open". */
function StageNode({ title, members, last }: { title: string; members: { step: Step; index: number; state?: NodeState; pending: boolean }[]; last: boolean }) {
  const first = members[0].step;
  const end = members[members.length - 1].step;
  const order = ["failed", "waiting", "succeeded", "skipped"] as const;
  const status = order.find((st) => members.some((m) => m.state?.status === st));
  const waiting = members.filter((m) => m.pending).length;
  return (
    <div className="group/node">
      <div className="mb-1.5 flex h-5 items-center gap-1.5 px-1 text-body-sm">
        <span className="font-medium text-(--color-primary)">
          {members[0].index + 1}–{members[members.length - 1].index + 1}
        </span>
        <span className="text-(--color-text-secondary)">Stage</span>
        <span className="ml-auto text-(--color-text-tertiary)">{members.length} steps</span>
      </div>
      <div className="relative cursor-pointer rounded-[16px] border border-(--color-border-default) bg-(--color-background-secondary) shadow-[0_1px_3px_rgb(0_0_0/0.06),4px_4px_0_-1px_var(--color-background-secondary),4px_4px_0_0_var(--color-border-default)] transition-shadow group-hover/node:shadow-[0_4px_14px_rgb(0_0_0/0.07),4px_4px_0_-1px_var(--color-background-secondary),4px_4px_0_0_var(--color-border-default)]">
        <Port piece={first.piece} side="in" />
        {!last && <Port piece={end.piece} side="out" />}
        <div className="flex items-center gap-2.5 border-b border-(--color-border-default) px-4 py-3">
          <span className="flex shrink-0 -space-x-2">
            {[...new Set(members.map((m) => m.step.piece))].slice(0, 3).map((p) => (
              <span key={p} className="rounded-circle ring-2 ring-(--color-background-secondary)">
                <PieceLogo piece={p} size={24} />
              </span>
            ))}
          </span>
          <span className="min-w-0 flex-1 truncate text-body-md font-medium text-(--color-text-primary)">{title}</span>
          {waiting > 0 && <span className="inline-flex h-5 shrink-0 items-center rounded-small bg-(--color-warning-lightest) px-1.5 text-label-sm font-medium whitespace-nowrap text-(--color-text-warning)">Needs approval</span>}
          {status && <StatusIcon status={status} />}
        </div>
        <ol className="space-y-1.5 px-4 py-3">
          {members.map((m) => (
            <li key={m.step.name} className="flex items-center gap-2 text-body-sm">
              <span className="w-5 shrink-0 text-right tabular-nums text-(--color-text-tertiary)">{m.index + 1}</span>
              <PieceLogo piece={m.step.piece} size={16} />
              <span className="min-w-0 flex-1 truncate text-(--color-text-primary)">{m.step.displayName}</span>
              {m.state?.status && <StatusIcon status={m.state.status} ms={m.state.ms} />}
            </li>
          ))}
        </ol>
        <p className="border-t border-(--color-border-default) px-4 py-2 text-body-sm text-(--color-text-clickable)">Open the {members.length} steps</p>
      </div>
    </div>
  );
}

function ifLine(step: Step): string | null {
  const c = onlyIf(step.input);
  return c ? `Only if ${who(c.value, "the value")} ${checkWords(c)}` : null;
}
function who(v: unknown, fallback: string): string {
  const t = v == null || v === "" ? fallback : String(v);
  if (!t.includes("{{")) return t;
  return t.replace(/\{\{[^}]*\}\}/g, (ref) => {
    const key = [...ref.matchAll(/\['([^']+)'\]/g)].at(-1)?.[1];
    return key ? REF_WORDS[key] ?? `the ${humanize(key).toLowerCase()} from an earlier step` : "data from an earlier step";
  });
}

function summary(s: Step, isTrigger: boolean): string {
  const i = s.input;
  switch (`${s.piece}/${s.op}`) {
    case "schedule/every_day":
      return `Every day · ${clock(i.hour, i.minute)}`;
    case "schedule/every_week":
      return `${DAYS[Number(i.day_of_the_week ?? 4)]} · ${clock(i.hour, i.minute)}`;
    case "schedule/every_x_minutes":
      return `Every ${i.minutes ?? 5} minutes`;
    case "google-sheets/get_rows":
      return i.days === "yesterday_vs_last_week" ? "Yesterday and the same day last week" : "All rows";
    case "korefi/build_pnl":
      return `Food ${i.food_pct ?? 30}% · Staff ${i.staff_mode === "month" ? `$${i.staff_month ?? 0}/store/month` : `${i.staff_pct ?? 30}%`}`;
    case "korefi/build_schedule":
      return i.week === "this" ? "This week" : "Next week";
    case "korefi/update_dashboard":
      return `${DASH_NAME[String(i.dashboard)] ?? "Chargebacks"} dashboard${String(i.pin ?? "yes") === "no" ? "" : " · pinned"}`;
    case "korefi/get_timesheets":
      return String(i.weeks ?? "4") === "1" ? "Last week" : `Last ${i.weeks ?? 4} weeks`;
    case "korefi/find_leakage":
      return "Overtime, clock-ins, overstaffing, breaks";
    case "korefi/forecast_labor":
      return "Next week, per shift";
    case "korefi/watch_overtime":
      return "This week: clocked + still scheduled";
    case "korefi/check_payroll":
      return "Latest pay week vs clock-ins";
    case "scheduling/get_shifts":
    case "scheduling/get_staff": {
      const from = i.source === "drive" ? `From Google Drive: the ${s.op === "get_staff" ? "Staff" : "Shifts"} sheet` : i.source === "ask" || i.source === "upload" ? `Asks you for a file${i.every_run === "yes" ? " every run" : " when it needs one"}` : i.source === "korefi" ? "From the KoreFi Schedule agent" : `From ${i.app ? appName(i.app) : "your scheduling app"}`;
      return `${from}${s.op === "get_shifts" ? " · today" : ""}`;
    }
    case "telegram-bot/invite_staff":
      return "Everyone gets their shifts · Yes or No";
    case "korefi/auto_cover":
      return `Ask the next person · call after ${i.call_after ?? 15} min · no overtime`;
    case "korefi/get_order_list":
      return `${i.source === "drive" ? "From Google Drive: the Order list sheet" : i.source === "ask" || i.source === "upload" ? "Asks you for a file" : "My restaurant: Suppliers, Order list"}${i.suppliers === "all" ? " · every supplier" : " · today's suppliers"}`;
    case "korefi/find_on_shift":
      return "One person per outlet, the shift lead first";
    case "mobile-app/ask_count":
      return `Staff phone app · ${i.outlet || "every outlet"}`;
    case "telegram-bot/ask_staff":
      return "Staff chat · Telegram and WhatsApp";
    case "wait/wait_for_replies":
      return `Pauses until everyone replies · up to ${i.minutes ?? 45} min`;
    case "telegram-bot/tell_managers":
      return i.about === "missing" ? "Only if something didn't arrive" : "Only if someone didn't reply";
    case "korefi/draft_orders":
      return "Replies against the order list · no reply: the usual";
    case "telegram-bot/request_approval":
      return `Approve · Order the usual · Skip · up to ${Math.round(Number(i.minutes ?? 240) / 60)} h`;
    case "gmail/send_email":
      return "One email per supplier";
    case "wait/delay_for":
      return `Pauses ${i.minutes ?? 120} min, until the delivery`;
    case "telegram-bot/ask_delivery_check":
      return "Whoever is on shift now";
    case "ai/ask":
      return i.model ? String(i.model) : "Your default AI";
    case "ai/agent": {
      const job = String(i.instructions ?? "").replace(/\{\{[^}]*\}\}/g, "").replace(/\s+/g, " ").trim();
      return job ? (job.length > 70 ? `${job.slice(0, 68)}…` : job) : "Tell it the job in plain English";
    }
    case "telegram-bot/send_text_message":
      if (invites(s)) return "To the owner and each manager · Invite staff button";
      return i.chat_id && !String(i.chat_id).includes("{{") ? `Chat ${i.chat_id}` : String(i.chat_id ?? "").includes("{{") ? "Replies in the same chat" : "Your default chat";
    case "whatsapp/send_message":
      return `${!i.to || String(i.to).toLowerCase() === "manager" ? "To the manager's phone" : `To ${who(i.to, "")}`}${i.invite_week ? " · Reply “invite”" : ""}`;
    case "korefi/new_file":
      return `${i.kind === "staff" ? "A staff list" : i.kind === "shifts" ? "Today's shifts" : i.kind === "order-list" ? "An order list" : "A staff list, shifts or order list"} · KoreFi chat or Telegram`;
    case "korefi/threshold":
      return `Checks every 15 min · ${i.check === "more_than" ? "over" : "under"} ${thresholdText(i.metric, i.value)}`;
    case "http/webhook":
      return "Your POS or Zapier calls its web address";
    case "approval/ask": {
      const choices = String(i.choices ?? "").split(",").map((x) => x.trim()).filter(Boolean);
      const to = !i.to || String(i.to).toLowerCase() === "owner" ? "the owner" : who(i.to, "");
      return `Asks ${to} · ${choices.join(" / ") || "no buttons yet"} · up to ${Math.round(Number(i.minutes ?? 240) / 60) || 1} h`;
    }
    case "phone/call":
      return `Calls ${who(i.to, "staff")}`;
    case "http/send_request":
      return `${i.method ?? "GET"} ${who(i.url, "")}`;
    default:
      return opOf(s.piece, s.op, isTrigger)?.title ?? "Settings";
  }
}

// ───────── what a step made, inline ─────────

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
/** The AI Agent's tools, as the owner would say them (server/agent.ts). */
const TOOL_NAME: Record<string, string> = { get_sales: "sales", get_chargebacks: "chargebacks", get_payout_check: "payouts", get_costs: "cost settings", check_labor: "labor", get_restaurant_info: "your settings" };
const stripHtml = (t: string) => t.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");

function Empty({ text }: { text: string }) {
  return <div className="grid h-24 place-items-center rounded-medium border border-dashed border-(--color-border-default) px-4 text-center text-body-sm text-(--color-text-tertiary)">{text}</div>;
}

function Preview({ step, output }: { step: Step; output: unknown }) {
  const kind = `${step.piece}/${step.op}`;
  const tz = useTimezone();
  if (step.piece === "schedule")
    return (
      <div className="flex items-baseline gap-2">
        <span className="text-subtitle-lg font-medium tabular-nums text-(--color-text-primary)">{step.op === "every_x_minutes" ? `${step.input.minutes ?? 5} min` : clock(step.input.hour, step.input.minute)}</span>
        <span className="text-body-sm text-(--color-text-secondary)">{step.op === "every_week" ? DAYS[Number(step.input.day_of_the_week ?? 4)] : step.op === "every_day" ? "every day" : step.op === "every_month" ? `monthly, day ${Number(step.input.day_of_the_month ?? 1)}` : "repeating"}
          {step.op !== "every_x_minutes" && ` · ${tzName(tz)}`}
        </span>
      </div>
    );
  if (output === undefined) return <Empty text={step.op === "new_message" || step.op === "read_message" ? "A message to the bot starts the agent." : "Press Run to see what this step makes."} />;

  if (kind === "approval/ask" && isObj(output)) {
    const answered = typeof output.answer === "string" && output.answered !== false;
    return (
      <div className="space-y-1">
        <p className="text-body-sm text-(--color-text-secondary)">{String(output.question ?? "")}</p>
        <p className="text-body-md text-(--color-text-primary)">
          {output.answer ? (
            <>
              <span className="font-medium">{String(output.answer)}</span>
              <span className="text-(--color-text-secondary)">{answered && output.by ? ` · ${String(output.by)}` : answered ? "" : " · nobody answered in time"}</span>
            </>
          ) : (
            <span className="text-(--color-text-secondary)">Waiting for {String(output.to ?? "an answer")}…</span>
          )}
        </p>
      </div>
    );
  }
  if (kind === "google-sheets/get_rows" && isObj(output) && Array.isArray(output.rows)) {
    const rows = output.rows as Record<string, unknown>[];
    const cols = Object.keys(rows[0] ?? {}).slice(0, 3);
    return (
      <div>
        <p className="mb-2 text-body-sm text-(--color-text-secondary)">
          <span className="font-medium text-(--color-text-primary)">{rows.length.toLocaleString("en-US")} rows</span>
          {typeof output.day === "string" && ` · ${output.day}${typeof output.compareDay === "string" ? ` vs ${output.compareDay}` : ""}`}
        </p>
        <div className="overflow-hidden rounded-medium border border-(--color-border-default)">
          <table className="w-full table-fixed text-body-sm">
            <thead className="bg-(--color-neutral-lightest) text-(--color-text-secondary)">
              <tr>
                {cols.map((c) => (
                  <th key={c} className="truncate px-2 py-1 text-left font-medium">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 4).map((r, i) => (
                <tr key={i} className="border-t border-(--color-border-default)">
                  {cols.map((c) => (
                    <td key={c} className="truncate px-2 py-1 text-(--color-text-primary)">
                      {String(r[c] ?? "")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (kind === "korefi/build_pnl" && isObj(output) && isObj(output.fmt)) {
    const f = output.fmt as Record<string, string>;
    const tiles = [
      ["Sales", f.sales],
      ["Kept after fees", f.kept],
      ["Profit", f.profit],
      ["Margin", f.margin],
    ];
    return (
      <div>
        <p className="mb-2 text-body-sm text-(--color-text-secondary)">{f.day}</p>
        <dl className="grid grid-cols-2 gap-2">
          {tiles.map(([l, v]) => (
            <div key={l} className="rounded-medium bg-(--color-neutral-lightest) px-2.5 py-2">
              <dt className="text-body-sm text-(--color-text-secondary)">{l}</dt>
              <dd className="text-body-lg font-medium tabular-nums text-(--color-text-primary)">{v}</dd>
            </div>
          ))}
        </dl>
        {f.vsLastWeek && <p className="mt-2 line-clamp-2 text-body-sm text-(--color-text-secondary)">{f.vsLastWeek}</p>}
      </div>
    );
  }

  if (kind === "korefi/build_schedule" && isObj(output) && isObj(output.fmt)) {
    const f = output.fmt as Record<string, string>;
    return (
      <div className="text-body-sm text-(--color-text-secondary)">
        <p className="text-body-md font-medium text-(--color-text-primary)">{f.week}</p>
        {[f.filled, f.staff, `Labor ${f.labor}`].map((l) => (
          <p key={l} className="mt-1">
            {l}
          </p>
        ))}
      </div>
    );
  }

  if ((kind === "korefi/find_leakage" || kind === "korefi/forecast_labor" || kind === "korefi/watch_overtime" || kind === "korefi/check_payroll") && isObj(output) && isObj(output.fmt)) {
    const f = output.fmt as Record<string, string>;
    const lines = kind === "korefi/find_leakage" ? [`Leakage ${f.leak}`, `Labor ${f.labor}`] : kind === "korefi/forecast_labor" ? [f.sales, f.counts] : kind === "korefi/watch_overtime" ? [f.through, f.cost] : [f.payroll, `Paid extra: ${f.overpaid}`, f.counts];
    return (
      <div className="text-body-sm text-(--color-text-secondary)">
        <p className="text-body-md font-medium text-(--color-text-primary)">{f.week}</p>
        {lines.map((l) => (
          <p key={l} className="mt-1">
            {l}
          </p>
        ))}
      </div>
    );
  }

  if ((kind === "korefi/get_app_payouts" || kind === "korefi/get_pos_orders") && isObj(output) && Array.isArray(output.byApp))
    return (
      <div className="text-body-sm text-(--color-text-secondary)">
        <p className="text-body-md font-medium text-(--color-text-primary)">
          {Number(output.orders ?? 0).toLocaleString("en-US")} orders · {String(output.label ?? "")}
        </p>
        {(output.byApp as { app: string; sales: number; paid?: number }[]).map((a) => (
          <p key={a.app} className="mt-1 flex justify-between gap-2 tabular-nums">
            <span>{a.app}</span>
            <span>
              ${Math.round(a.sales).toLocaleString("en-US")}
              {a.paid !== undefined && ` → $${Math.round(a.paid).toLocaleString("en-US")}`}
            </span>
          </p>
        ))}
      </div>
    );

  if (kind === "korefi/match_orders" && isObj(output) && isObj(output.fmt)) {
    const f = output.fmt as Record<string, string>;
    const lines = [["Sales", f.sales], ["Commission", `−${f.commission}`], ["Promotions", `−${f.promotions}`], ["Ads", `−${f.ads}`], ["Error charges", `−${f.errorCharges}`], ["Paid to you", f.paid]];
    return (
      <div className="text-body-sm text-(--color-text-secondary)">
        <p className="text-body-md font-medium text-(--color-text-primary)">
          {f.good} of {f.checked} check out
        </p>
        <p className="mt-1">{f.things}</p>
        <dl className="mt-2 space-y-1 border-t border-(--color-border-default) pt-2 tabular-nums">
          {lines.map(([l, v]) => (
            <div key={l} className="flex justify-between gap-2 last:font-medium last:text-(--color-text-primary)">
              <dt>{l}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    );
  }

  if (kind === "korefi/get_timesheets" && isObj(output))
    return (
      <p className="text-body-sm text-(--color-text-secondary)">
        {String(output.label ?? "")} · {String(output.shifts ?? 0)} shifts · {String(output.people ?? 0)} people
      </p>
    );

  if (kind === "korefi/update_dashboard" && isObj(output))
    return (
      <div className="rounded-medium border border-(--color-border-default) p-3">
        <p className="text-body-sm font-medium text-(--color-text-primary)">{DASH_NAME[String(output.id ?? "").replace(/^dash-/, "")] ?? "Chargebacks"} dashboard updated</p>
        {typeof output.note === "string" && output.note && <p className="mt-1 line-clamp-4 text-body-sm whitespace-pre-line text-(--color-text-secondary)">{stripHtml(output.note)}</p>}
        {typeof output.url === "string" && (
          <a href={output.url} className="mt-2 inline-block text-body-sm text-(--color-text-clickable) underline-offset-2 hover:underline" data-nodrag>
            Open it
          </a>
        )}
      </div>
    );

  if (step.piece === "whatsapp" && isObj(output) && typeof output.text === "string")
    return (
      <div className="flex justify-end">
        <p className="line-clamp-[10] max-w-[92%] rounded-[14px] rounded-br-[4px] bg-[#DCF8C6] px-3 py-2 text-body-sm whitespace-pre-line text-[#111B21]">{output.text.replace(/\*/g, "")}</p>
      </div>
    );
  if (step.piece === "telegram-bot" && isObj(output)) {
    const msg = isObj(output.message) ? output.message : output;
    const text = typeof msg.text === "string" ? stripHtml(msg.text) : "";
    const outgoing = step.op === "send_text_message";
    return (
      <div className={cn("flex", outgoing ? "justify-end" : "justify-start")}>
        <p className={cn("line-clamp-[10] max-w-[92%] rounded-[14px] px-3 py-2 text-body-sm whitespace-pre-line", outgoing ? "rounded-br-[4px] bg-[#E3F2FD] text-(--color-text-primary)" : "rounded-bl-[4px] bg-(--color-neutral-lightest) text-(--color-text-primary)")}>{text || "Voice note"}</p>
      </div>
    );
  }

  // The AI Agent: its answer, what it looked up, and any figure it couldn't trace to KoreFi's numbers.
  if (kind === "ai/agent" && isObj(output) && typeof output.text === "string") {
    const tools = Array.isArray(output.tools) ? (output.tools as { tool: string; ok: boolean }[]) : [];
    const nums = isObj(output.numbers) ? (output.numbers as { checked: number; unverified: string[] }) : { checked: 0, unverified: [] };
    return (
      <div className="flex flex-col gap-2">
        <p className="line-clamp-[9] text-body-sm leading-5 whitespace-pre-line text-(--color-text-primary)">{output.text}</p>
        {tools.length > 0 && <p className="text-body-sm text-(--color-text-secondary)">Looked at: {[...new Set(tools.map((t) => TOOL_NAME[t.tool] ?? t.tool))].join(", ")}</p>}
        <p className={cn("text-body-sm", nums.unverified.length ? "text-(--color-text-warning)" : "text-(--color-text-secondary)")}>
          {nums.unverified.length ? `Not found in KoreFi's numbers: ${nums.unverified.join(", ")}` : nums.checked ? `All ${nums.checked} figures match KoreFi's numbers` : "No figures in the answer"}
        </p>
      </div>
    );
  }

  if (isObj(output) && typeof output.text === "string") return <p className="line-clamp-[9] text-body-sm leading-5 whitespace-pre-line text-(--color-text-primary)">{stripHtml(output.text)}</p>;

  // Anything else: its first few plain values.
  if (isObj(output)) {
    const flat = Object.entries(output).filter(([, v]) => v === null || typeof v !== "object").slice(0, 5);
    const lists = Object.entries(output).filter(([, v]) => Array.isArray(v)).slice(0, 2);
    return (
      <dl className="space-y-1">
        {flat.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 text-body-sm">
            <dt className="text-(--color-text-secondary)">{humanize(k)}</dt>
            <dd className="truncate text-right text-(--color-text-primary)">{String(v)}</dd>
          </div>
        ))}
        {lists.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 text-body-sm">
            <dt className="text-(--color-text-secondary)">{humanize(k)}</dt>
            <dd className="text-(--color-text-primary)">{(v as unknown[]).length} rows</dd>
          </div>
        ))}
      </dl>
    );
  }
  return <p className="text-body-sm text-(--color-text-primary)">{String(output)}</p>;
}
