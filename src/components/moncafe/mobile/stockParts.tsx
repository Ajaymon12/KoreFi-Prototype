"use client";
// The stock count as a card in the staff's chat, and the stock a manager sees once it's shared.

import { useEffect, useState } from "react";
import { Check, ChevronLeft, LogOut, Monitor, Smartphone } from "lucide-react";
import { isLow, settled, zonesOf } from "@/lib/moncafe/countCall";
import { itemName, screenWord, unitWord, zoneName } from "@/lib/moncafe/languages";
import type { CountCard } from "@/lib/moncafe/staffPractice";
import { FULL_COOKIE, type Me } from "@/lib/moncafe/people";
import { isLowLine, type OutletStock, type StockLine } from "@/lib/moncafe/stock";
import { Card, css, Notice, RoundButton, Row } from "./phoneParts";
import { Art, clock, Picture, staff } from "./staffParts";

const LOW = "rounded-full bg-[#fff0e3] px-2 py-px text-[12px] leading-4 font-medium text-[#b84a06]";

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
const when = (iso: string) => (new Date(iso).toDateString() === new Date().toDateString() ? `today at ${clock(Date.parse(iso))}` : `${day(iso)} at ${clock(Date.parse(iso))}`);
const amount = (i: StockLine, n: number) => `${n}${i.unit ? ` ${n === 1 ? i.unit : i.units}` : ""}`;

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

const openFull = () => {
  document.cookie = `${FULL_COOKIE}=1; path=/; samesite=lax`;
  window.location.assign("/");
};
/**
 * Stock at each outlet, from the counts staff shared. Looks for a new one while it's open.
 * `me`: a manager who is signed in, for whom this is the first screen. Without: a look from the practice day.
 */
export function ManagerStock({ onBack, me, problem: trouble, onSignOut }: { onBack: () => void; me: Me | null; problem: string; onSignOut: () => void }) {
  const [all, setAll] = useState<OutletStock[] | null>(null);
  const [problem, setProblem] = useState("");
  const [picked, setPicked] = useState("");
  useEffect(() => {
    let on = true;
    const load = async () => {
      if (document.hidden) return;
      const res = await fetch("/api/moncafe/stock", { cache: "no-store", signal: AbortSignal.timeout(10_000) }).catch(() => null);
      const r = (await res?.json().catch(() => null)) as { outlets?: OutletStock[]; error?: string } | null;
      if (!on) return;
      if (r?.outlets) setAll(r.outlets);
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
  const s = all?.find((x) => x.outlet === picked) ?? all?.[0];
  const low = s?.items.filter(isLowLine) ?? [];
  const zones = s ? [...new Set(s.items.map((i) => i.place))] : [];
  return (
    <div className={staff.screen}>
      <div className={`${staff.scroll} ${staff.page}`} style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "calc(24px + env(safe-area-inset-bottom))" }}>
        <header className="flex items-center gap-3 px-4 pt-4 pb-3">
          {!me && <RoundButton aria-label="Back" onClick={onBack}><ChevronLeft size={22} /></RoundButton>}
          <div className="min-w-0 flex-1">
            <h1 className="text-[28px] leading-9 font-medium">Stock</h1>
            <p className="text-[15px] leading-5 text-[#6f6f6f]">{me ? `Hi ${me.name.split(" ")[0]}` : "Manager view"}{s ? `, ${s.outlet}` : ""}</p>
          </div>
        </header>
        <div className="flex flex-col gap-3 px-4">
          {problem && <Notice title={problem} />}
          {all && all.length > 1 && (
            <div className={`${staff.switch} overflow-x-auto`}>
              {all.map((o) => <button key={o.outlet} type="button" aria-pressed={o === s} onClick={() => setPicked(o.outlet)} className="px-3 whitespace-nowrap">{o.outlet}</button>)}
            </div>
          )}
          {all && !s && (
            <section className={`${staff.now} flex items-center gap-3`}>
              <div className="flex flex-1 flex-col gap-1">
                <h2 className="text-[22px] leading-[29px] font-medium">No count yet</h2>
                <p className="text-[15px] leading-5 text-[#6f6f6f]">The stock shows here as soon as staff share a count.</p>
              </div>
              <Art name="inventory-full" size={96} />
            </section>
          )}
          {s && (
            <>
              <section className={`${staff.now} flex flex-col gap-1`} aria-live="polite">
                <h2 className="text-[20px] leading-[26px] font-medium">{s.by.split(" ")[0]} shared a count</h2>
                <p className="text-[15px] leading-5 text-[#6f6f6f]">{s.counted} of {s.items.length} items, {when(s.at)}</p>
                <p className={`text-[15px] leading-5 ${low.length ? "text-[#b84a06]" : "text-[#6f6f6f]"}`}>{low.length ? `Low: ${low.map((i) => i.name.toLowerCase()).join(", ")}` : "Nothing is low"}</p>
              </section>
              {!!s.notes.length && <Card title="Notes from staff">{s.notes.map((n) => <p key={n} className="py-3 text-[16px]">{n}</p>)}</Card>}
              {zones.map((z) => <Card key={z} title={z}>{s.items.filter((i) => i.place === z).map((i) => <Line key={i.key} i={i} last={s.at} />)}</Card>)}
            </>
          )}
          {me && (
            <div className={css.rows}>
              <Row icon={Monitor} title="Full workspace" detail="Agents, dashboards and settings. Best on a computer" onClick={openFull} />
              <Row icon={Smartphone} title="Try the staff app" detail="A practice day, as Nora" onClick={onBack} />
              <Row icon={LogOut} title="Sign out" detail={me.email} onClick={onSignOut} />
            </div>
          )}
          {trouble && <Notice title={trouble} />}
        </div>
      </div>
    </div>
  );
}
