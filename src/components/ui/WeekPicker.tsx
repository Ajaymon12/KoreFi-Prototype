"use client";
// Picks whole Monday–Sunday weeks (Figma "Payouts dashboard" row E): ‹ and › step one period, the chip opens presets
// beside a month. A preset or a week applies as soon as it's clicked; only Custom weeks has Apply.
// Weeks are ISO days ("2026-12-21"), each its Monday. Nothing here knows what the weeks are used for.
import { useCallback, useRef, useState } from "react";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "./Button";
import { useDismiss } from "@/components/dashboard/useDismiss";
import { cn } from "@/lib/utils";

const DAY = 86_400_000;
const ms = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const mondayOf = (t: number) => t - ((new Date(t).getUTCDay() + 6) % 7) * DAY;
const say = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
/** "Dec 21 – 27", "Nov 30 – Dec 6" */
const span = (from: number, to: number) => (new Date(from).getUTCMonth() === new Date(to).getUTCMonth() ? `${say(from)} – ${new Date(to).getUTCDate()}` : `${say(from)} – ${say(to)}`);

export type Weeks = { from: string; to: string };
type Props = {
  value: Weeks;
  onChange: (v: Weeks) => void;
  /** Today, as an ISO day: later weeks can't be picked. */
  today: string;
  /** How many weeks back can be picked, and the most at once. */
  back: number;
  most: number;
};

const iconButton = "grid size-8 shrink-0 place-items-center rounded-medium border border-(--color-border-default) bg-(--color-background-secondary) text-(--color-text-primary) outline-none transition-colors hover:bg-(--color-neutral-lightest) focus-visible:outline-2 focus-visible:outline-(--color-focus-primary) disabled:pointer-events-none disabled:opacity-40";

function Month({ at, outside, lo, hi, now, first, onPick, onHover }: { at: number; /** Show the days around the month too. */ outside: boolean; lo: number | null; hi: number | null; now: number; first: number; onPick: (monday: number) => void; onHover: (monday: number | null) => void }) {
  const month = new Date(at).getUTCMonth();
  const start = mondayOf(at);
  const end = Date.UTC(new Date(at).getUTCFullYear(), month + 1, 0);
  const rows = Array.from({ length: Math.floor((mondayOf(end) - start) / (7 * DAY)) + 1 }, (_, i) => start + i * 7 * DAY);
  return (
    <div className="w-[224px] text-center text-body-sm" onMouseLeave={() => onHover(null)}>
      <div aria-hidden className="grid grid-cols-7 text-(--color-text-secondary)">
        {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
          <span key={d} className="grid h-8 place-items-center">
            {d}
          </span>
        ))}
      </div>
      <div className="space-y-0.5">
        {rows.map((monday) => {
          const off = monday > now || monday < first;
          const on = lo !== null && hi !== null && monday >= lo && monday <= hi;
          // One button a week: any day in it picks the whole week.
          return (
            <button
              key={monday}
              type="button"
              disabled={off}
              aria-pressed={on}
              aria-label={`Week of ${span(monday, monday + 6 * DAY)}`}
              onClick={() => onPick(monday)}
              onMouseEnter={() => onHover(monday)}
              onFocus={() => onHover(monday)}
              className={cn("grid w-full grid-cols-7 rounded-medium text-body-md tabular-nums outline-none focus-visible:outline-2 focus-visible:outline-(--color-focus-primary)", on ? "bg-(--brand-300)" : "enabled:hover:bg-(--color-neutral-lightest)")}
            >
              {Array.from({ length: 7 }, (_, d) => {
                const t = monday + d * DAY;
                const inside = new Date(t).getUTCMonth() === month;
                const edge = on && ((monday === lo && d === 0) || (monday === hi && d === 6));
                return (
                  <span key={d} className={cn("grid h-8 place-items-center rounded-medium", edge && (inside || outside) ? "bg-(--color-primary-solid) font-medium text-(--color-text-inverse-primary)" : t === now0(now) ? "border border-(--brand-700) font-medium text-(--color-text-primary)" : off ? "text-(--color-text-disabled)" : inside ? "text-(--color-text-primary)" : "text-(--color-text-secondary)")}>
                    {inside || outside ? new Date(t).getUTCDate() : ""}
                  </span>
                );
              })}
            </button>
          );
        })}
      </div>
    </div>
  );
}
const now0 = (now: number) => now - (now % DAY);

export function WeekPicker({ value, onChange, today, back, most }: Props) {
  const now = ms(today);
  const current = mondayOf(now);
  const first = current - (back + 1) * 7 * DAY;
  const [from, to] = [ms(value.from), ms(value.to)];
  const weeks = Math.round((to - from) / (7 * DAY)) + 1;

  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(false);
  const [draft, setDraft] = useState<{ a: number; b: number | null } | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  /** The first day of the month shown (the right one of two for Custom weeks). */
  const [view, setView] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const chip = useRef<HTMLButtonElement>(null);
  const dismiss = useCallback(() => setOpen(false), [setOpen]);
  const close = () => {
    setOpen(false);
    chip.current?.focus();
  };
  useDismiss(root, open, dismiss);

  const monthOf = (t: number, by = 0) => Date.UTC(new Date(t).getUTCFullYear(), new Date(t).getUTCMonth() + by, 1);
  const presets = [
    { label: "This week", from: current, to: current, tip: `${span(current, current + 6 * DAY)}, not finished yet` },
    { label: "Last week", from: current - 7 * DAY, to: current - 7 * DAY, tip: span(current - 7 * DAY, current - DAY) },
    { label: "Last 4 weeks", from: current - 28 * DAY, to: current - 7 * DAY, tip: span(current - 28 * DAY, current - DAY) },
    { label: "Last 12 weeks", from: current - 84 * DAY, to: current - 7 * DAY, tip: span(current - 84 * DAY, current - DAY) },
  ];
  const preset = presets.find((p) => p.from === from && p.to === to);
  const apply = (a: number, b: number) => {
    onChange({ from: iso(a), to: iso(b) });
    close();
  };
  const toggle = () => {
    setCustom(!preset && weeks > 1);
    setDraft({ a: from, b: to });
    setHover(null);
    setView(monthOf(to));
    setOpen((o) => !o);
  };
  const pick = (monday: number) => {
    if (!custom) return apply(monday, monday);
    setDraft((d) => (!d || d.b !== null ? { a: monday, b: null } : { a: Math.min(d.a, monday), b: Math.max(d.a, monday) }));
  };
  const step = (by: number) => {
    const [a, b] = [from + by * weeks * 7 * DAY, to + by * weeks * 7 * DAY];
    onChange({ from: iso(a), to: iso(b) });
  };

  const other = draft && (draft.b ?? hover ?? draft.a);
  const [lo, hi] = custom ? (draft ? [Math.min(draft.a, other!), Math.max(draft.a, other!)] : [null, null]) : [from, to];
  const picked = draft?.b != null ? Math.round((draft.b - draft.a) / (7 * DAY)) + 1 : 0;
  const months = custom ? [monthOf(view, -1), view] : [view];
  const canNext = monthOf(view, 1) <= now;
  const canBack = months[0] > first;

  return (
    <div ref={root} className="relative flex items-center gap-1.5">
      <button type="button" aria-label={weeks === 1 ? "Previous week" : `Previous ${weeks} weeks`} disabled={from - weeks * 7 * DAY < first} onClick={() => step(-1)} className={iconButton}>
        <ChevronLeft aria-hidden className="size-4" />
      </button>
      <button
        ref={chip}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={toggle}
        className="flex h-8 items-center gap-1.5 rounded-medium border border-(--color-border-default) bg-(--color-background-secondary) px-2.5 text-menu-sm text-(--color-text-primary) outline-none transition-colors hover:bg-(--color-neutral-lightest) focus-visible:outline-2 focus-visible:outline-(--color-focus-primary) aria-expanded:bg-(--color-neutral-lightest)"
      >
        <CalendarDays aria-hidden className="size-3.5 text-(--color-text-secondary)" />
        {from === current && weeks === 1 ? "This week" : weeks === 1 ? "Week" : `${weeks} weeks`} · {span(from, to + 6 * DAY)}
        <ChevronDown aria-hidden className={cn("size-3.5 text-(--color-text-secondary) transition-transform", open && "rotate-180")} />
      </button>
      <button type="button" aria-label={weeks === 1 ? "Next week" : `Next ${weeks} weeks`} disabled={to + weeks * 7 * DAY > current} onClick={() => step(1)} className={iconButton}>
        <ChevronRight aria-hidden className="size-4" />
      </button>

      {open && (
        <div role="dialog" aria-label="Pick weeks" className="absolute top-full left-0 z-30 mt-1.5 flex w-max max-w-[calc(100vw-2rem)] flex-col overflow-auto rounded-large border border-(--color-border-default) bg-(--color-background-secondary) shadow-[0_8px_24px_rgb(0_0_0/0.12)] sm:flex-row">
          <ul className="grid shrink-0 grid-cols-2 content-start gap-0.5 border-b border-(--color-border-default) p-1.5 sm:w-40 sm:grid-cols-1 sm:border-r sm:border-b-0">
            {[...presets, null].map((p) => {
              const on = p ? !custom && p === preset : custom;
              return (
                <li key={p?.label ?? "custom"} className={cn(!p && "sm:mt-1 sm:border-t sm:border-(--color-border-default) sm:pt-1.5")}>
                  <button
                    type="button"
                    title={p?.tip}
                    aria-pressed={on}
                    onClick={() => (p ? apply(p.from, p.to) : (setCustom(true), setDraft(null)))}
                    className={cn("flex h-8 w-full items-center rounded-medium px-2.5 text-menu-md outline-none transition-colors focus-visible:outline-2 focus-visible:outline-(--color-focus-primary)", on ? "bg-(--brand-300) font-medium text-(--color-text-clickable)" : "text-(--color-text-primary) hover:bg-(--color-neutral-lightest)")}
                  >
                    {p?.label ?? "Custom weeks"}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="p-4">
            <p className="text-body-md font-medium text-(--color-text-primary)">{custom ? "Custom weeks" : "Select a week"}</p>
            <p className="text-body-sm text-(--color-text-secondary)">{custom ? `Click the first week, then the last week. Up to ${most} weeks.` : "Click any day to view its Mon – Sun week."}</p>
            <div className="mt-3 flex flex-wrap gap-6">
              {months.map((m, i) => (
                <div key={m} className={cn(custom && i === 0 && "max-sm:hidden")}>
                  <div className="mb-1 flex h-8 items-center justify-between">
                    <button type="button" aria-label="Previous month" disabled={!canBack} onClick={() => setView(monthOf(view, -1))} className={cn(iconButton, i > 0 && "sm:invisible")}>
                      <ChevronLeft aria-hidden className="size-4" />
                    </button>
                    <span className="text-body-md font-medium text-(--color-text-primary)">{new Date(m).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })}</span>
                    <button type="button" aria-label="Next month" disabled={!canNext} onClick={() => setView(monthOf(view, 1))} className={cn(iconButton, i < months.length - 1 && "invisible")}>
                      <ChevronRight aria-hidden className="size-4" />
                    </button>
                  </div>
                  <Month at={m} outside={!custom} lo={lo} hi={hi} now={now} first={first} onPick={pick} onHover={custom && draft?.b === null ? setHover : () => {}} />
                </div>
              ))}
            </div>
            {custom && (
              <div className="mt-4 flex items-center justify-end gap-2 border-t border-(--color-border-default) pt-3">
                {picked > most && <p className="mr-auto text-body-sm text-(--color-text-danger)">That’s {picked} weeks. Pick {most} or fewer.</p>}
                <Button size="small" onClick={close}>
                  Cancel
                </Button>
                <Button type="primary" size="small" disabled={!picked || picked > most} onClick={() => draft?.b != null && apply(draft.a, draft.b)}>
                  {picked ? `Apply ${picked} ${picked === 1 ? "week" : "weeks"}` : "Apply"}
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
