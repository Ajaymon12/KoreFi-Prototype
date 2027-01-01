"use client";
// Today as a summary: a ring for what's done, what's next, and a tile with one number for each part of the app.
// Design: Figma "Phone / Summary ring" (978:46302) and "Phone / Summary tile" (972:46033), screens 2.1 and 8.1.

import type { ReactNode } from "react";
import { Check, ChevronRight } from "lucide-react";
import { asset } from "@/lib/asset";
import { NEXT } from "@/lib/moncafe/demoLock";
import type { StockLine } from "@/lib/moncafe/stock";
import { Picture, staff } from "./staffParts";

/** While KoreFi opens (Figma 860:18071). Also in the page's first HTML, so it's there before any code has loaded. */
export const Opening = () => (
  <div role="status" aria-label="Opening KoreFi" className="fixed inset-0 grid place-items-center bg-white">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={asset("/phone/mark.svg")} alt="" width={67} height={72} className={staff.opening} />
  </div>
);

const R = 48;
const ROUND = 2 * Math.PI * R;
/** How many are done. With none at all it's a tick. Sunken like the switch, with its white knob where they've got to. It only shows progress. */
export function Ring({ done, total, word = "done", of = (n, all) => `${n} of ${all}` }: { done: number; total: number; word?: string; of?: (n: number, all: number) => string }) {
  const share = total ? Math.min(1, done / total) : 0;
  return (
    <div className="relative grid size-28 shrink-0 place-items-center" role="img" aria-label={total ? `${of(done, total)} ${word}` : "Nothing to do"}>
      <svg viewBox="0 0 112 112" className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx="56" cy="56" r={R} fill="none" stroke="#e9e4df" strokeWidth="16" />
        {share > 0 && <circle cx="56" cy="56" r={R} fill="none" stroke="#f5660a" strokeWidth="16" strokeLinecap="round" strokeDasharray={`${share * ROUND} ${ROUND}`} style={{ transition: "stroke-dasharray 500ms ease-out" }} />}
      </svg>
      <span aria-hidden className="absolute inset-0 rounded-full shadow-[inset_0_2px_4px_rgb(74_52_42/0.22)]" />
      <span aria-hidden className="absolute inset-4 rounded-full bg-white shadow-[0_-1px_3px_rgb(74_52_42/0.2)]" />
      {total > 0 && (
        <span aria-hidden className="absolute inset-0 transition-transform duration-500 ease-out motion-reduce:transition-none" style={{ transform: `rotate(${share * 360}deg)` }}>
          <span className="absolute top-0.5 left-1/2 grid size-3 -translate-x-1/2 place-items-center rounded-full bg-white shadow-[0_1px_2px_rgb(74_52_42/0.35)]">{share === 1 && <Check size={9} strokeWidth={3.5} className="text-[#d9610f]" />}</span>
        </span>
      )}
      {total ? <span className="relative text-center" aria-hidden><span className="block text-[18px] leading-6 font-medium">{of(done, total)}</span><span className="block text-[13px] leading-4 text-[#6f6f6f]">{word}</span></span> : <Check size={32} className="relative text-[#d9610f]" aria-hidden />}
    </div>
  );
}

const Go = () => <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-[#f4eee8]"><ChevronRight size={14} strokeWidth={2.5} /></span>;

/** `children`: what to do about it, under the ring. */
export function ToDo({ done, total, label = "Next", title, detail, onOpen, children }: { done: number; total: number; label?: string; title: string; detail: string; onOpen?: () => void; children?: ReactNode }) {
  const body = (
    <>
      <span className="flex items-center gap-2"><span className="flex-1 text-[16px] font-medium">To do today</span>{onOpen && <Go />}</span>
      <span className="mt-3 flex items-center gap-5">
        <Ring done={done} total={total} />
        <span className="flex min-w-0 flex-1 flex-col gap-1 leading-[1.3]">
          {label && <span className="text-[13px] font-medium text-[#b84300]">{label}</span>}
          <span className="text-[18px] font-medium">{title}</span>
          <span className="text-[14px] text-[#6f6f6f]">{detail}</span>
        </span>
      </span>
    </>
  );
  return (
    <section className={staff.now} aria-live="polite">
      {onOpen ? <button type="button" onClick={onOpen} className="block w-full text-left">{body}</button> : body}
      {children}
    </section>
  );
}

export const Tiles = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-2 gap-3">{children}</div>;
/** One part of the app: its title, one number and a small picture. */
export function Tile({ title, label, value, onOpen, children }: { title: string; label: string; value: string; onOpen?: () => void; children?: ReactNode }) {
  return (
    <button type="button" disabled={!onOpen} onClick={onOpen} className={staff.summary}>
      <span className="flex items-center gap-2"><span className="flex-1 text-[16px] font-medium">{title}</span>{onOpen && <Go />}</span>
      <span className="mt-2 block text-[13px] leading-4 text-[#6f6f6f]">{label}</span>
      <span className="block truncate text-[24px] leading-[29px] font-medium tabular-nums">{value}</span>
      <span className="mt-2.5 block h-10">{children}</span>
    </button>
  );
}
/** Not open yet, in a customer demo. */
export const LockedTile = ({ title }: { title: string }) => (
  <div className={`${staff.summary} opacity-60`}><p className="text-[16px] font-medium">{title}</p><p className="mt-2 text-[14px] leading-5 text-[#6f6f6f]">{NEXT}</p></div>
);

export const ItemPictures = ({ names }: { names: string[] }) => <span className="flex items-center gap-2.5 pt-1">{names.slice(0, 3).map((n) => <Picture key={n} name={n} />)}{names.length > 3 && <span className="text-[14px] text-[#6f6f6f]">+{names.length - 3}</span>}</span>;
/** A bar for each item: how far it is above or below its minimum. Orange is low. */
export const StockBars = ({ items }: { items: StockLine[] }) => (
  <span className="flex h-10 items-end justify-between" aria-hidden>
    {items.map((i) => {
      const low = i.low != null && i.count != null && i.count < i.low;
      const share = i.count == null ? 0 : i.low ? Math.min(1, i.count / (i.low * 2)) : 1;
      return <span key={i.key} className="w-2 rounded" style={{ height: 6 + share * 30, background: low ? "#f5660a" : "#f4e6db" }} />;
    })}
  </span>
);
/** Monday to Sunday. `mark`: orange, lower. `on`: darker. */
export const WeekBars = ({ mark = [], on = [] }: { mark?: number[]; on?: number[] }) => (
  <span className="flex justify-between" aria-hidden>
    {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
      <span key={i} className="flex flex-col items-center gap-1">
        <span className="flex h-[22px] w-3.5 items-end"><span className="w-full rounded" style={{ height: mark.includes(i) ? 14 : 22, background: mark.includes(i) ? "#f5660a" : on.includes(i) ? "#d9a878" : "#f4e6db" }} /></span>
        <span className="text-[11px] leading-[13px]" style={{ color: mark.includes(i) ? "#b84300" : "#6f6f6f" }}>{d}</span>
      </span>
    ))}
  </span>
);
export const Chips = ({ names }: { names: string[] }) => <span className="flex gap-1.5 pt-1.5">{names.map((n) => <span key={n} className="rounded-full bg-[#f4eee8] px-2.5 py-[5px] text-[13px] leading-4">{n}</span>)}</span>;
/** 0 for Monday. */
export const dayIndex = (iso: string) => (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
