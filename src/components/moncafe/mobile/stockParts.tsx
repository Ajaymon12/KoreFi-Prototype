"use client";
// The stock count as a card in the staff's chat, and the stock a manager sees once it's shared.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check } from "lucide-react";
import { isLow, settled, zonesOf } from "@/lib/moncafe/countCall";
import { itemName, screenWord, unitWord, zoneName } from "@/lib/moncafe/languages";
import type { CountCard } from "@/lib/moncafe/staffPractice";
import { isSample, stockKey } from "@/lib/moncafe/managerPractice";
import { isLowLine, type OutletStock, type StockLine } from "@/lib/moncafe/stock";
import { Card } from "./phoneParts";
import { clock, Picture, staff } from "./staffParts";

export const LOW = "shrink-0 rounded-full bg-[#fff0e3] px-2 py-px text-[12px] leading-4 font-medium text-[#b84a06]";

/** `onFix`: a number can still be changed. Left out once it's shared. */
export function StockCard({ card, onFix }: { card: CountCard; onFix?: (key: string) => void }) {
  const { lang } = card;
  const low = card.items.filter(isLow).length;
  return (
    <section aria-label="Your count" className={`${staff.from} ${staff.wide} !rounded-[18px]`}>
      <header className="flex items-baseline justify-between gap-3 border-b border-[#e9e5e2] pb-2">
        <h3 className="font-medium">{card.outlet}</h3>
        <span className="text-[13px] leading-[18px] text-[#6f6f6f]">{card.items.filter(settled).length} / {card.items.length}{low > 0 && <span className="text-[#b84a06]">, {low} {screenWord("low", lang).toLowerCase()}</span>}</span>
      </header>
      {zonesOf(card.items).map((z) => (
        <div key={z.zone} className="pt-2">
          <h4 className="text-[13px] leading-[18px] text-[#6f6f6f]">{zoneName(z.zone, lang)}</h4>
          {z.items.map((i) => (
            <button key={i.key} type="button" disabled={!onFix} onClick={() => onFix?.(i.key)} className="flex min-h-11 w-full items-center gap-2.5 text-left">
              <Picture name={i.name} />
              <span className="min-w-0 flex-1 text-[15px] leading-[19px]">{itemName(i.name, lang)}</span>
              {isLow(i) && <span className={LOW}>{screenWord("low", lang)}</span>}
              <span className={`shrink-0 text-right text-[15px] ${settled(i) && !i.na ? "font-medium" : "text-[#6f6f6f]"}`}>{i.na ? screenWord("na", lang) : i.count == null ? "–" : `${i.count} ${unitWord(i.count === 1 ? i.unit : i.units, lang)}`}</span>
            </button>
          ))}
        </div>
      ))}
      {!!card.notes.length && (
        <div className="mt-2 border-t border-[#e9e5e2] pt-2">
          <h4 className="text-[13px] leading-[18px] text-[#6f6f6f]">{screenWord("notes", lang)}</h4>
          {card.notes.map((n) => <p key={n} className="text-[15px] leading-5">{n}</p>)}
        </div>
      )}
      <p className="mt-2 flex items-center gap-1.5 border-t border-[#e9e5e2] pt-2 text-[13px] leading-[18px] text-[#6f6f6f]">
        {card.shared ? <><Check size={16} className="text-[#d9610f]" aria-hidden />{screenWord("shared", lang)}, {clock(card.shared)}</> : screenWord("change", lang)}
      </p>
    </section>
  );
}

// ───────── The manager's side ─────────

const EVERY = 8_000;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
export const when = (iso: string) => (new Date(iso).toDateString() === new Date().toDateString() ? `today at ${clock(Date.parse(iso))}` : `${day(iso)} at ${clock(Date.parse(iso))}`);
export const amount = (i: StockLine, n: number) => `${n}${i.unit ? ` ${n === 1 ? i.unit : i.units}` : ""}`;

function Line({ i, last }: { i: StockLine; last: string }) {
  const old = i.count != null && i.at !== last;
  const detail = i.count == null ? "" : old ? `${i.na ? "Not there today" : "Not in this count"}, from ${day(i.at)}` : i.was != null && i.was !== i.count ? `Was ${amount(i, i.was)}` : "";
  return (
    <div className="flex min-h-[56px] items-center gap-3 py-1.5">
      <Picture name={i.name} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[16px] font-medium">{i.name}</span>
        {isLowLine(i) && <span className="text-[13px] leading-[18px] text-[#b84a06]">Low, minimum {i.low}</span>}
        {detail && <span className="text-[13px] leading-[18px] text-[#6f6f6f]">{detail}</span>}
      </span>
      <span className={`shrink-0 text-[16px] ${i.count == null ? "text-[#6f6f6f]" : ""}`}>{i.count == null ? (i.na ? "Not there today" : "Not counted") : amount(i, i.count)}</span>
    </div>
  );
}

/** The newest stock at each outlet. Looks for a new count while the app is open. `all` null: still loading. */
/** `onNew`: a count that came in while the app was open. */
export function useStock(onNew?: (o: OutletStock) => void) {
  const news = useRef(onNew);
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    news.current = onNew;
  });
  const [all, setAll] = useState<OutletStock[] | null>(null);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let on = true;
    const load = async () => {
      if (document.hidden) return;
      const res = await fetch("/api/moncafe/stock", { cache: "no-store", signal: AbortSignal.timeout(10_000) }).catch(() => null);
      const r = (await res?.json().catch(() => null)) as { outlets?: OutletStock[]; error?: string } | null;
      if (!on) return;
      if (r?.outlets) {
        setAll(r.outlets);
        const fresh = known.current && r.outlets.find((o) => !known.current!.has(stockKey(o)));
        known.current = new Set(r.outlets.map(stockKey));
        if (fresh) news.current?.(fresh);
      }
      setProblem(r?.outlets ? "" : res && res.status < 500 && r?.error ? r.error : "Couldn’t load the stock. Trying again.");
    };
    void load();
    const t = setInterval(load, EVERY);
    document.addEventListener("visibilitychange", load);
    return () => {
      on = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", load);
    };
  }, []);
  const update = (o: OutletStock) => setAll((l) => (l ?? []).map((x) => (x.outlet === o.outlet ? o : x)));
  return { all, problem, update };
}

/** The stock at one outlet. `order`: what comes after the count: checking the order, or what was ordered. */
export function StockAt({ s, order }: { s: OutletStock; order?: ReactNode }) {
  const low = s.items.filter(isLowLine);
  return (
    <>
      <section className={`${staff.now} flex flex-col gap-1`} aria-live="polite">
        <h2 className="text-[20px] leading-[26px] font-medium">{isSample(s) ? "Sample count" : `${s.by.split(" ")[0]} shared a count`}</h2>
        <p className="text-[15px] leading-5 text-[#6f6f6f]">{s.counted} of {s.items.length} items, {when(s.at)}</p>
        <p className={`text-[15px] leading-5 ${low.length ? "text-[#b84a06]" : "text-[#6f6f6f]"}`}>{low.length ? `Low: ${low.map((i) => i.name.toLowerCase()).join(", ")}` : "Nothing is low"}</p>
        {order}
      </section>
      {!!s.notes.length && <Card title="Notes from staff">{s.notes.map((n) => <p key={n} className="py-3 text-[16px]">{n}</p>)}</Card>}
      {[...new Set(s.items.map((i) => i.place))].map((z) => <Card key={z} title={z}>{s.items.filter((i) => i.place === z).map((i) => <Line key={i.key} i={i} last={s.at} />)}</Card>)}
    </>
  );
}
