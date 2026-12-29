"use client";
// The look the stock-count call shares with the screens around it: the top bar, the flowing wave, KoreFi with a badge and
// the card of items. Design: Figma "Stock count call, full flow (light)" 1195:68848.

import type { ReactNode } from "react";
import { Check, ChevronLeft, Flag } from "lucide-react";
import { asset } from "@/lib/asset";
import { countText, type CountCallItem } from "@/lib/moncafe/countCall";
import { screenWord, unitWord, type Lang } from "@/lib/moncafe/languages";
import { withUnit } from "@/lib/moncafe/staffPractice";
import look from "./call.module.css";
import { Button, RoundButton } from "./phoneParts";
import { Art, length, staff } from "./staffParts";

export { look };

export const Backdrop = ({ lang, children }: { lang: Lang; children: ReactNode }) => (
  <div lang={lang} className={`${staff.screen} ${staff.chat} ${staff.rise}`} style={{ backgroundImage: `url(${asset("/phone/chat-background.svg")})`, paddingTop: "env(safe-area-inset-top)" }}>{children}</div>
);

/** `onFlag`: something went wrong. Left out when there's no count to talk about. */
export const CallHeader = ({ seconds, back, onBack, onFlag }: { seconds: number; back: string; onBack: () => void; onFlag?: () => void }) => (
  <header className="relative z-[2] flex shrink-0 items-center gap-2 px-4 pt-2">
    <RoundButton aria-label={back} onClick={onBack}><ChevronLeft size={22} /></RoundButton>
    <div className={look.name}>
      <Art name="inventory-small" size={28} />
      <h1 className="text-[17px] leading-[22px] font-medium">Stock count</h1>
      <span className="text-[14px] text-[#5f5753] tabular-nums">{length(seconds)}</span>
    </div>
    <span className="flex-1" />
    {onFlag && <RoundButton aria-label="Feedback" onClick={onFlag}><Flag size={20} strokeWidth={1.75} /></RoundButton>}
  </header>
);

/** Two lines that flow. Flat when nobody is talking. */
const line = (height: number, from: number) => `M0 ${28 + from}${Array.from({ length: 8 }, (_, i) => ` q16 ${i % 2 ? height : -height} 32 0`).join("")}`;
export const FlowWave = ({ phase, word }: { phase: string; word: string }) => (
  <div className={look.wave} data-phase={phase}>
    <svg viewBox="0 0 130 56" aria-hidden>
      <g className={look.soft}><path d={line(22, 0)} /></g>
      <g className={look.main}><path d={line(-26, 0)} /></g>
    </svg>
    <span role="status">{word}</span>
  </div>
);

/** KoreFi, with a small badge for what happened. */
export const Badged = ({ size = 88, orange, children }: { size?: number; orange?: boolean; children?: ReactNode }) => (
  <span className="relative block w-max" aria-hidden>
    <Art name="inventory-small" size={size} />
    {children && <span className={look.badge} data-orange={orange || undefined}>{children}</span>}
  </span>
);

/** The heading of a screen in the middle of the call. */
export const Words = ({ title, detail }: { title: string; detail?: string }) => (
  <div className="flex flex-col gap-1 text-center">
    <h2 className="text-[20px] leading-7 font-medium text-balance">{title}</h2>
    {detail && <p className="text-[16px] leading-6 text-balance text-[#5f5753]">{detail}</p>}
  </div>
);

export const ItemsCard = ({ title, aside, children }: { title: string; aside?: string; children: ReactNode }) => (
  <section className={look.card}>
    <div className="flex items-baseline justify-between gap-3 py-2.5"><h3 className="text-[16px] font-medium">{title}</h3>{aside && <span className="text-[14px] text-[#5f5753]">{aside}</span>}</div>
    {children}
  </section>
);
/** `was`: the number before, crossed out. */
export const ItemRow = ({ picture, title, detail, value, was, tick }: { picture: ReactNode; title: string; detail?: string; value: string; was?: string; tick?: boolean }) => (
  <div className={look.row}>
    {picture}
    <span className="flex min-w-0 flex-1 flex-col"><span className="text-[17px] leading-[22px] font-medium">{title}</span>{detail && <span className="text-[13px] leading-[18px] text-[#5f5753]">{detail}</span>}</span>
    <span className="shrink-0 text-right text-[19px] leading-6 font-medium tabular-nums">{was && <s className="mr-2 font-normal text-[#6f6f6f]">{was}</s>}{value}</span>
    {tick && <Check size={18} className="shrink-0 text-[#d9610f]" aria-hidden />}
  </div>
);

/** Two answers, the main one on the right. They stack when larger text needs the room. */
export const TwoButtons = ({ left, right }: { left: { label: string; onClick: () => void; disabled?: boolean }; right: { label: string; onClick: () => void; disabled?: boolean } }) => (
  <div className={look.two}>
    <Button kind="glass" disabled={left.disabled} onClick={left.onClick}>{left.label}</Button>
    <Button kind="dark" disabled={right.disabled} onClick={right.onClick}>{right.label}</Button>
  </div>
);

/** "bag, 10 lb": what one is. */
export const oneOf = (i: CountCallItem, lang: Lang) => (i.packs ? screenWord("sizes", lang).replace("2", String(i.packs.sizes.length)) : i.size ? `${unitWord(i.unit || "each", lang)}, ${i.size}` : unitWord(i.units, lang));
/** The number, and what it counts, apart: "2" and "bags". */
export function numberOf(i: CountCallItem, n: number, lang: Lang): [string, string] {
  if (i.packs) return [countText(i, n).replace(/ g$/, ""), "g"];
  return [String(n), unitWord(withUnit(i, n).replace(/^[\d.,]+ ?/, ""), lang)];
}
export const amountOf = (i: CountCallItem, n: number, lang: Lang) => numberOf(i, n, lang).filter(Boolean).join(" ");
