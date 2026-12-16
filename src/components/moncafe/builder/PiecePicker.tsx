"use client";
// The step picker that opens from a "+" (or a node's Replace), after Activepieces': search on top, category tabs
// (Explore, AI, Apps, Utility), the pieces on the left and the hovered piece's actions (or triggers) on the right.
import { useEffect, useMemo, useRef, useState } from "react";
import { LayoutGrid, Puzzle, Search, Sparkles, Wrench } from "lucide-react";
import { cn } from "@/lib/utils";
import { piecesFor } from "@/lib/moncafe/customer";
import { usePlace } from "../place";
import { type Category, type Op, type Piece } from "@/lib/moncafe/pieces";
import { AP, PieceLogo } from "./ui";

type Tab = "explore" | Category;
const TABS: { id: Tab; label: string; Icon: typeof LayoutGrid }[] = [
  { id: "explore", label: "Explore", Icon: LayoutGrid },
  { id: "ai", label: "AI & Agents", Icon: Sparkles },
  { id: "apps", label: "Apps", Icon: Puzzle },
  { id: "utility", label: "Utility", Icon: Wrench },
];

export function PiecePicker({ anchor, trigger, onPick, onClose }: { anchor: DOMRect; trigger: boolean; onPick: (piece: Piece, op: Op) => void; onClose: () => void }) {
  const { customer } = usePlace();
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<Tab>("explore");
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return piecesFor(customer).filter((p) => (trigger ? p.triggers : p.actions).length)
      .filter((p) => tab === "explore" || p.category === tab)
      .filter((p) => !needle || `${p.title} ${p.blurb} ${(trigger ? p.triggers : p.actions).map((o) => o.title).join(" ")}`.toLowerCase().includes(needle));
  }, [q, tab, trigger, customer]);
  const [hover, setHover] = useState<string | null>(null);
  const current = list.find((p) => p.name === hover) ?? list[0];
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const down = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [onClose]);

  // Above the "+" when there's room (as in Activepieces), else below; centred on it and kept on screen.
  const W = 600;
  const H = 390;
  const left = Math.min(Math.max(8, anchor.left + anchor.width / 2 - W / 2), window.innerWidth - W - 8);
  const top = anchor.top - H - 12 > 8 ? anchor.top - H - 12 : Math.min(anchor.bottom + 12, window.innerHeight - H - 8);

  return (
    <div ref={ref} role="dialog" aria-label={trigger ? "Select a trigger" : "Add a step"} className="fixed z-[70] flex flex-col overflow-hidden rounded-large border border-(--color-border-default) bg-white shadow-[0_16px_48px_rgb(0_0_0/0.18)]" style={{ left, top, width: W, height: H }}>
      <div className="p-2">
        <label className="flex h-9 items-center gap-2 rounded-medium border border-(--color-border-default) px-3 focus-within:border-(--color-primary)">
          <Search className="size-4 text-(--color-text-secondary)" aria-hidden />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search pieces" className="min-w-0 flex-1 bg-transparent text-body-md outline-none" />
        </label>
      </div>
      <div role="tablist" className="flex border-b border-(--color-border-default) px-2">
        {TABS.map(({ id, label, Icon }) => (
          <button key={id} role="tab" type="button" aria-selected={tab === id} onClick={() => setTab(id)} className="flex w-24 flex-col items-center gap-1 border-b-2 pt-1 pb-2 text-body-sm" style={{ borderColor: tab === id ? AP.primary : "transparent", color: tab === id ? AP.primary : "var(--color-text-primary)" }}>
            <Icon className="size-4" aria-hidden />
            <span className="truncate">{label}</span>
          </button>
        ))}
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[220px_1fr]">
        <ul className="overflow-y-auto border-r border-(--color-border-default) p-1.5">
          {list.map((p) => (
            <li key={p.name}>
              <button type="button" onMouseEnter={() => setHover(p.name)} onFocus={() => setHover(p.name)} onClick={() => setHover(p.name)} className={cn("flex w-full items-center gap-2.5 rounded-medium px-2 py-1.5 text-left text-body-md", current?.name === p.name ? "bg-(--color-neutral-lightest)" : "hover:bg-(--color-neutral-lightest)")}>
                <PieceLogo piece={p.name} size={28} />
                <span className="truncate text-(--color-text-primary)">{p.title}</span>
              </button>
            </li>
          ))}
          {!list.length && <li className="px-2 py-6 text-center text-body-md text-(--color-text-secondary)">No pieces found</li>}
        </ul>
        <ul className="overflow-y-auto p-1.5">
          {current &&
            (trigger ? current.triggers : current.actions).map((o) => (
              <li key={o.name}>
                <button type="button" onClick={() => onPick(current, o)} className="w-full rounded-medium px-3 py-2 text-left hover:bg-(--color-brand-lightest)">
                  <span className="block text-body-md font-medium text-(--color-text-primary)">{o.title}</span>
                  <span className="line-clamp-2 block text-body-sm text-(--color-text-secondary)">{o.blurb}</span>
                </button>
              </li>
            ))}
        </ul>
      </div>
    </div>
  );
}
