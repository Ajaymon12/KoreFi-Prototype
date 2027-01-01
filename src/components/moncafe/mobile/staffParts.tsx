"use client";
// Pictures and small pieces of the staff phone app. Look: staff.module.css, on top of phoneParts.

import { createElement, type CSSProperties } from "react";
import { asset } from "@/lib/asset";
import { dayOfMonth, hoursText, shortDay, type Shift } from "@/lib/moncafe/staffPractice";
import { itemIcon } from "./phoneParts";
import staff from "./staff.module.css";

export { staff };

// Width over height, as drawn.
const ART = { "shifts-small": 49.6 / 46, "shifts-full": 1, "inventory-small": 104.085 / 96, "inventory-full": 1, "korefi-chef": 107.6 / 109.85 } as const;
export type ArtName = keyof typeof ART;
/** KoreFi's characters. `-full` has hands and legs, for 64px and up. */
export const Art = ({ name, size, className }: { name: ArtName; size: number; className?: string }) => (
  // eslint-disable-next-line @next/next/no-img-element -- a small local drawing, already the right size
  <img src={asset(`/phone/${name}.svg`)} alt="" width={Math.round(size * ART[name])} height={size} className={`max-w-none ${className ?? ""}`} style={{ height: size, width: size * ART[name] }} />
);

// Where each picture is in the sheets: a column (0 to 2) and a row (0 or 1).
const PICTURES: [RegExp, "a" | "b" | "c" | "d", number, number][] = [
  [/oat/i, "a", 0, 0],
  [/milk/i, "b", 0, 0],
  [/bean|espresso|coffee/i, "a", 1, 0],
  [/matcha|tea/i, "a", 2, 0],
  [/almond/i, "b", 1, 0],
  [/croissant/i, "a", 0, 1],
  [/avocado/i, "a", 1, 1],
  [/shallot/i, "c", 1, 0],
  [/garlic/i, "c", 2, 0],
  [/pork/i, "c", 0, 1],
  [/tofu/i, "c", 1, 1],
  [/cilantro|coriander/i, "c", 2, 1],
  [/basil/i, "d", 0, 0],
  [/bell pepper/i, "d", 1, 0],
  [/chill?i/i, "d", 2, 0],
  [/chicken breast/i, "d", 0, 1],
  [/chicken thigh/i, "d", 1, 1],
  [/\boil\b/i, "c", 0, 0],
];
/** What an item looks like, from its name. An item with no picture gets its icon. */
export function Picture({ name, size = 32 }: { name: string; size?: number }) {
  const p = PICTURES.find(([re]) => re.test(name));
  if (!p)
    return (
      <span className="grid shrink-0 place-items-center" style={{ width: size, height: size }}>
        {createElement(itemIcon(name), { size: size * 0.6, strokeWidth: 1.75, "aria-hidden": true })}
      </span>
    );
  return <span aria-hidden className={staff.picture} style={{ width: size, height: size, backgroundImage: `url(${asset(`/phone/items-${p[1]}.webp`)})`, backgroundPosition: `${[1.92, 50, 98.08][p[2]]}% ${[3.7, 96.3][p[3]]}%` }} />;
}

export const TabIcon = ({ name }: { name: "home" | "shifts" | "chat" | "user" | "users" }) => <i aria-hidden style={{ "--icon": `url(${asset(`/phone/icon-${name}.svg`)})` } as CSSProperties} />;

export const DateTile = ({ date }: { date: string }) => (
  <span className={staff.date}>
    <span className="text-[11px] leading-[13px] text-[#6f6f6f]">{shortDay(date)}</span>
    <span className="text-[15px] leading-[18px] font-medium">{dayOfMonth(date)}</span>
  </span>
);
export const ShiftLine = ({ shift, detail }: { shift: Shift; detail: string }) => (
  <>
    <DateTile date={shift.date} />
    <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
      <span className="text-[15px] leading-normal font-medium">{hoursText(shift)}</span>
      <span className="text-[13px] leading-normal text-[#6f6f6f]">{detail}</span>
    </span>
  </>
);

export const clock = (at: number) => new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
export const length = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, "0")}`;
