"use client";
// Pieces every phone screen shares (Figma "Phone / …" components). Look: phone.module.css.

import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Bean, Check, ChevronRight, Croissant, Leaf, Milk, Package, Wheat, type LucideIcon } from "lucide-react";
import css from "./phone.module.css";

export { css };
type B = ButtonHTMLAttributes<HTMLButtonElement>;

export const Button = ({ kind, className = "", ...p }: B & { kind: "orange" | "dark" | "glass" }) => <button type="button" {...p} className={`${css.button} ${css[kind]} ${className}`} />;
export const RoundButton = ({ className = "", ...p }: B & { "aria-label": string }) => <button type="button" {...p} className={`${css.round} ${className}`} />;

/** `phase`: listening, speaking, or anything else for still. */
export const Wave = ({ phase }: { phase: string }) => (
  <div className={css.wave} data-phase={phase} aria-hidden>
    {[0.4, 0.6, 0.4, 0.8, 1, 0.7, 0.9, 0.5, 0.7, 0.35, 0.5].map((h, i) => (
      <i key={i} style={{ "--h": h, animationDelay: `${(i * 137) % 480}ms` } as React.CSSProperties} />
    ))}
  </div>
);

const Avocado = ((p: { size?: number }) => (
  <svg width={p.size} height={p.size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M13.465 3.464a5 5 0 0 1 7.07 7.072c-1.204 1.203-2.38 2.89-2.614 4.577a8 8 0 1 1-9.035-9.033c1.687-.235 3.375-1.411 4.579-2.616Z" />
    <circle cx="10" cy="14" r="3" />
  </svg>
)) as unknown as LucideIcon;
// What an item is, from its name. Anything else is a box.
const ICONS: [RegExp, LucideIcon][] = [
  [/oat|soy|almond milk|wheat|flour|bread/i, Wheat],
  [/milk|cream|dairy/i, Milk],
  [/bean|coffee|espresso/i, Bean],
  [/tea|matcha|herb|lettuce|spinach/i, Leaf],
  [/croissant|pastr|baker|bagel|muffin/i, Croissant],
  [/avocado|produce/i, Avocado],
];
export const itemIcon = (name: string) => ICONS.find(([re]) => re.test(name))?.[1] ?? Package;

/** One line of a card. With `onClick` it's a button and gets an arrow; `done` shows a tick. */
export function Row({ icon: Icon, title, detail, value, done, muted, onClick, label }: { icon?: LucideIcon; title: string; detail?: string; value?: string; done?: boolean; muted?: boolean; onClick?: () => void; label?: string }) {
  const body = (
    <>
      {Icon && (
        <span className={css.tile}>
          <Icon size={20} strokeWidth={1.75} aria-hidden />
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
        <span className="text-[15px] leading-[1.4] font-medium">{title}</span>
        {detail && <span className="text-[13px] leading-[1.4] text-[#6f6f6f]">{detail}</span>}
      </span>
      {value && <span className={`shrink-0 text-[15px] ${muted ? "text-[#6f6f6f]" : ""}`}>{value}</span>}
      {done && <Check size={18} className="shrink-0 text-[#f76808]" aria-label="Counted" />}
      {onClick && <ChevronRight size={18} className="shrink-0 text-[#6f6f6f]" aria-hidden />}
    </>
  );
  const cls = "flex min-h-[60px] w-full items-center gap-3 py-2.5";
  return onClick ? (
    <button type="button" onClick={onClick} aria-label={label} className={cls}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** `aside`: the small text on the right of the title. */
export const Card = ({ title, aside, children }: { title?: string; aside?: string; children: ReactNode }) => (
  <section className={`${css.card} ${title ? "" : "!pt-1"}`}>
    {title && (
      <div className="flex items-baseline justify-between border-b border-[#e9e5e2] pb-3">
        <h2 className="text-[18px] leading-tight font-medium text-[#1f1c1a]">{title}</h2>
        {aside && <span className="text-[14px] text-[#6f6f6f]">{aside}</span>}
      </div>
    )}
    <div className={css.rows}>{children}</div>
  </section>
);

export const Notice = ({ title, detail }: { title: string; detail?: string }) => (
  <div role="alert" className={css.notice}>
    <span className="size-2 shrink-0 rounded-full bg-[#cd2b31]" />
    <span className="flex flex-col gap-0.5">
      <span className="text-[15px] font-medium text-[#cd2b31]">{title}</span>
      {detail && <span className="text-[13px] text-[#6f6f6f]">{detail}</span>}
    </span>
  </div>
);

/** A pop-up from the bottom. Esc, the back of the screen and `onClose` all close it. */
export function Sheet({ title, detail, onClose, children }: { title: string; detail?: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    // Opening it picks the first button, which draws a box round it. Start on the sheet itself instead.
    d.focus();
  }, []);
  /** Slides away, then closes. */
  const leave = () => {
    const d = ref.current!;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return d.close();
    d.animate({ transform: "translateY(100%)" }, { duration: 180, easing: "ease-in" }).onfinish = () => d.close();
  };
  return (
    <dialog ref={ref} tabIndex={-1} aria-label={title} onClose={onClose} onClick={(e) => e.target === e.currentTarget && leave()} className={css.sheet}>
      <div className="flex flex-col gap-4">
        <span className="mx-auto h-1 w-9 rounded-full bg-[#dcd6d1]" aria-hidden />
        <div className="flex flex-col gap-0.5">
          <h2 className="text-[22px] leading-tight font-medium text-[#1f1c1a]">{title}</h2>
          {detail && <p className="text-[15px] text-[#6f6f6f]">{detail}</p>}
        </div>
        {children}
      </div>
    </dialog>
  );
}
