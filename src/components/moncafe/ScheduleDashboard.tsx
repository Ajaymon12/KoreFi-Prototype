"use client";
// Mon' Cafe's Staff schedule dashboard: the week the Schedule generation flow built, or a past one. Laid out as the P&L
// page is, from the same parts (finance/reportParts): the filter bar, three cards, then one grid table. Its lines are the
// outlets, under their manager, and each opens into its people. Click a shift to change who works it: the same steps as
// the buttons managers get in Telegram. The agent's note isn't shown: replies change the schedule after it's written.
import { Fragment, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CalendarDays, Check, Circle, Loader2, Sparkles, Store as StoreIcon } from "lucide-react";
import { Button } from "@/components/shadcn/button";
import { Skeleton } from "@/components/shadcn/skeleton";
import { PickOne } from "@/components/mvp3/controls";
import { BarRow, CardTray, LineName, RowsHead, SearchBox, SectionRow, TreeGuide, bad, edgeOf, good, grid, dataTable, headRowOf, nameCellOf, reportCard, rowCls, strongRow, useScrolled } from "@/components/finance/reportParts";
import { NoOutlets, OutletFilters, OutletUniverse, useOutletFilter } from "@/components/mvp2/OutletFilters";
import { PinButton, ScheduleControl } from "@/components/mvp3/AgentDashboard";
import { Note } from "@/components/mvp3/pageParts";
import { PageHeader } from "@/components/shell/PageHeader";
import { NO_FILTER, setPill } from "@/lib/finance/outletFilter";
import { mc, SCHEDULE_CHANGED, useMc } from "@/lib/moncafe/client";
import { ROLE_IDS, ROLES, timeText } from "@/lib/moncafe/knowledge";
import { MONCAFE_STORES } from "@/lib/moncafe/outlets";
import { scheduleFilter } from "@/lib/moncafe/scheduleAsk";
import type { SeenShift as Shift, WeekView } from "@/lib/moncafe/server/weeks";
import type { Dashboard } from "@/lib/mvp3/dashboards";
import type { RunView } from "@/lib/moncafe/pieces";
import { cn } from "@/lib/utils";
import { InviteDialog, ShiftDialog } from "./ScheduleDialogs";
import { dayName, shiftTimes } from "./scheduleText";

type Outlet = WeekView["outlets"][number];
type Person = { id: string; name: string | null; role: Shift["role"]; shifts: Shift[] };

const num = (n: number) => Math.round(n).toLocaleString("en-US");
const usd = (n: number) => `$${num(n)}`;
const hoursOf = (shifts: Shift[]) => shifts.reduce((n, s) => n + (s.person && s.status !== "out" ? (s.end - s.start) / 60 : 0), 0);
/** Nobody is working it. */
const missing = (s: Shift) => !s.covered && (!s.person || s.status === "out");
const isOver = (s: Shift) => new Date(`${s.date}T00:00:00`).getTime() + s.end * 60_000 <= Date.now();
const storesOf = (names?: string[]) => MONCAFE_STORES.filter((o) => names?.includes(o.name)).map((o) => o.store);
const UNIVERSE = MONCAFE_STORES.map((o) => o.store);

function reply(s: Shift): { text: string; tone: string } | null {
  if (!s.person) return { text: "Open", tone: "text-(--color-text-danger)" };
  if (s.status === "out") return { text: s.asked ? `Asked ${s.asked.split(" ")[0]}` : (s.why ?? "Can't work"), tone: s.covered ? "text-(--color-text-secondary)" : "text-(--color-text-danger)" };
  if (s.coverFor) return { text: `Covers ${s.coverFor.split(" ")[0]}`, tone: "text-(--color-text-success)" };
  if (s.status === "confirmed") return { text: "Confirmed", tone: "text-(--color-text-success)" };
  return s.status === "waiting" ? { text: "Invited", tone: "text-(--color-text-secondary)" } : null;
}

/** An outlet's people, shifts nobody has first. */
function peopleOf(shifts: Shift[]): Person[] {
  const rows = new Map<string, Person>();
  for (const s of shifts) {
    const id = `${s.person ?? ""}|${s.role}`;
    if (!rows.has(id)) rows.set(id, { id, name: s.person, role: s.role, shifts: [] });
    rows.get(id)!.shifts.push(s);
  }
  return [...rows.values()].sort((a, b) => Number(!!a.name) - Number(!!b.name) || ROLE_IDS.indexOf(a.role) - ROLE_IDS.indexOf(b.role) || (a.name ?? "").localeCompare(b.name ?? ""));
}

// ───────────────────────── Cards ─────────────────────────

const { title, sub, big } = reportCard;
// Side by side from a narrower width than the P&L's, so the table is in view beside the chat.
const card = cn(reportCard.card, "@2xl/cards:flex-1 @2xl/cards:basis-0 @max-4xl/cards:p-4");

/** Up to three, about the outlets in view. Beside the chat, two. */
function Insights({ w, outlets, onCover, onView }: { w: WeekView; outlets: Outlet[]; onCover: (s: Shift) => void; onView: (outlet: string) => void }) {
  const { data, error } = useMc(() => mc.scheduleInsights(w.weekStart), "", `insights:${w.weekStart}`);
  if (!data && !error) return <Skeleton className="h-30 w-full" />;
  const show = (data ?? []).filter((x) => outlets.some((o) => o.name === x.outlet)).slice(0, 3);
  if (!show.length) return <p className={sub}>{error ? "Insights couldn't be loaded." : "Nothing else stands out this week."}</p>;
  return (
    <ul className="flex flex-col gap-3 @2xl/cards:@max-4xl/cards:[&>li:nth-child(3)]:hidden">
      {show.map((x) => {
        const s = x.shift && w.shifts.find((y) => y.date === x.shift!.date && y.outlet === x.shift!.outlet && y.part === x.shift!.part && y.role === x.shift!.role && y.person === x.shift!.person);
        return (
          <li key={x.id} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5 text-body-sm">
            <div className="min-w-[150px] flex-1">
              <div className="font-medium text-(--color-text-primary)">{x.title}</div>
              <div className="text-(--color-text-secondary)">{x.text}</div>
            </div>
            {s ? s.asked ? <span className="shrink-0 text-(--color-text-secondary)">Asked {s.asked.split(" ")[0]}</span> : <Button variant="secondary" size="sm" className="shrink-0" onClick={() => onCover(s)}>Find cover</Button> : <Button variant="ghost" size="sm" className="shrink-0" onClick={() => onView(x.outlet)}>View</Button>}
          </li>
        );
      })}
    </ul>
  );
}

function Cards({ w, outlets, shifts, hours, onCover, onView }: { w: WeekView; outlets: Outlet[]; shifts: Shift[]; hours: { planned: number; worked: number } | null; onCover: (s: Shift) => void; onView: (outlet: string) => void }) {
  const sum = (key: "hours" | "cost" | "sales" | "shifts") => outlets.reduce((n, o) => n + o[key], 0);
  const gaps = shifts.filter(missing).length;
  // Who can't work and who covers: a change means new insights.
  const changes = w.shifts.flatMap((s) => (s.status === "out" || s.coverFor || !s.person ? `${s.person}${s.date}${s.outlet}${s.status}` : [])).join();
  const people = new Set(shifts.filter((s) => s.person && s.status !== "out").map((s) => s.person)).size;
  const days = [...new Set(w.shifts.map((s) => s.date))].sort().map((date) => ({ date, hours: hoursOf(shifts.filter((s) => s.date === date)) }));
  const most = Math.max(1, ...days.map((d) => d.hours));
  const costly = [...outlets].sort((a, b) => b.laborPct - a.laborPct).slice(0, 4);
  return (
    <CardTray label="AI insights, hours and labor cost" className="@2xl/cards:flex-row">
      <div className={card}>
        <div className="space-y-1">
          <p className={cn(title, "flex items-center gap-1.5")}>
            <Sparkles aria-hidden className="size-4 text-(--color-primary)" />
            AI insights
          </p>
          <p className={sub}>
            {gaps ? <span className="text-(--color-text-danger)">{`${gaps} of ${num(sum("shifts"))} shifts ${w.past ? "weren't covered" : gaps === 1 ? "needs someone" : "need someone"}`}</span> : `All ${num(sum("shifts"))} shifts ${w.past ? "were covered" : "have someone"}`}
          </p>
        </div>
        <Insights key={`${w.weekStart}|${changes}`} w={w} outlets={outlets} onCover={onCover} onView={onView} />
      </div>

      <div className={card}>
        <div className="space-y-1">
          <p className={title}>Hours</p>
          <p className={sub}>{w.past ? "Worked" : "Planned"} by {people} people</p>
        </div>
        <p className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
          <span className={cn(big, "text-(--color-text-primary)")}>{num(sum("hours"))}</span>
          {hours && <span className={sub}>{num(hours.worked)} worked so far</span>}
        </p>
        <div className="mt-auto space-y-2.5">
          <p className={sub}>Hours each day</p>
          <ul className="flex gap-1 @4xl/cards:gap-2">
            {days.map((d) => (
              <li key={d.date} className="flex min-w-0 flex-1 flex-col items-center gap-1 text-body-sm">
                <span className="text-(--color-text-primary) tabular-nums">{num(d.hours)}</span>
                <span className="flex h-12 w-full items-end">
                  <span className="w-full rounded-small bg-(--gray-600)" style={{ height: `${(d.hours / most) * 100}%` }} />
                </span>
                <span className="text-(--color-text-secondary)">{dayName(d.date, { weekday: "short" })}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className={card}>
        <div className="space-y-1">
          <p className={title}>Labor cost</p>
          <p className={sub}>Share of {w.past ? "" : "expected "}sales, target {w.target.replace(" of sales", "")}</p>
        </div>
        <p className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
          <span className={cn(big, "text-(--color-text-primary)")}>{((sum("cost") / (sum("sales") || 1)) * 100).toFixed(1)}%</span>
          <span className={sub}>
            {usd(sum("cost"))} of {usd(sum("sales"))}
          </span>
        </p>
        {outlets.length > 1 && (
          <div className="mt-auto space-y-2.5">
            <p className={sub}>Highest labor cost, share of sales</p>
            <ul className="space-y-2">
              {costly.map((o) => (
                <BarRow key={o.name} name={o.name} share={o.laborPct / (costly[0].laborPct || 1)} value={`${o.laborPct.toFixed(1)}%`} bad={o.overTarget} />
              ))}
            </ul>
          </div>
        )}
      </div>
    </CardTray>
  );
}

// ───────────────────────── Today ─────────────────────────

type Late = NonNullable<WeekView["lates"]>[number];

/** What's happening with one late arrival, in a few words, and whether it needs the manager. */
function lateStatus(l: Late, s: Shift | undefined): { text: string; tone: string; cover?: Shift } {
  const firstName = (n: string) => n.split(" ")[0];
  if (l.state === "here") return { text: `In, ${l.minutes} min late`, tone: "text-(--color-text-success)" };
  if (l.state === "eta") return { text: `On the way, about ${l.eta} min`, tone: "text-(--color-text-secondary)" };
  if (l.state === "asked") return { text: "Not in yet. Texted them", tone: "text-(--color-text-secondary)" };
  if (l.state === "called") return { text: "No reply. Called them", tone: "text-(--color-text-secondary)" };
  const what = l.noShow ? "No-show" : "Can't come";
  if (s?.coverFor === l.person) return { text: `${what}. ${firstName(s.person!)} is covering`, tone: "text-(--color-text-success)" };
  if (l.asked) return { text: `${what}. Asked ${firstName(l.asked)}`, tone: "text-(--color-text-secondary)" };
  return { text: `${what}. Needs someone`, tone: "text-(--color-text-danger)", cover: s?.status === "out" ? s : undefined };
}

/**
 * Today, as shifts start: how many people are in, and each late arrival as the agent deals with it (texted, called,
 * on the way, in, a no-show and who covers). Only the exceptions are listed. Updates as the page reloads.
 */
function Today({ w, outlets, onCover }: { w: WeekView; outlets: Outlet[]; onCover: (s: Shift) => void }) {
  const today = w.today;
  const here = (o: string) => outlets.some((x) => x.name === o);
  const shifts = w.shifts.filter((s) => s.date === today && here(s.outlet) && s.person);
  if (!today || !shifts.length) return null;
  const d = new Date();
  const now = d.getHours() * 60 + d.getMinutes();
  const lates = (w.lates ?? []).filter((l) => here(l.outlet));
  const started = shifts.filter((s) => s.start <= now && s.status !== "out");
  const notIn = lates.filter((l) => l.state === "asked" || l.state === "called" || l.state === "eta").length;
  const out = lates.filter((l) => l.state === "out").length;
  const next = shifts.filter((s) => s.start > now).sort((a, b) => a.start - b.start)[0];
  const rows = [...lates].reverse();
  const shown = rows.slice(0, 5);
  return (
    <CardTray label="Today: who's in">
      <div className={cn(reportCard.card, "gap-3")}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <div className="space-y-1">
            <p className={title}>Today</p>
            <p className={sub}>
              {started.length ? `${started.length - notIn} of ${started.length} in so far` : "No shifts have started yet"}
              {notIn > 0 && ` · ${notIn} running late`}
              {out > 0 && <span className="text-(--color-text-danger)">{` · ${out} not coming`}</span>}
              {next && ` · next start ${timeText(next.start)}`}
            </p>
          </div>
          <p className={sub}>Late arrivals are texted at 5 minutes and called at 15.</p>
        </div>
        {shown.length > 0 ? (
          <ul className="divide-y divide-(--color-border-default)">
            {shown.map((l) => {
              const s = w.shifts.find((x) => x.date === l.date && x.outlet === l.outlet && x.start === l.start && (x.person === l.person || x.coverFor === l.person));
              const st = lateStatus(l, s);
              return (
                <li key={`${l.person}|${l.start}`} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 text-body-sm first:pt-0 last:pb-0">
                  <div className="min-w-[150px] flex-1">
                    <div className="font-medium text-(--color-text-primary)">{l.person}</div>
                    <div className="text-(--color-text-secondary)">
                      {l.outlet} · {timeText(l.start)} shift
                    </div>
                  </div>
                  <span className={cn("shrink-0", st.tone)}>{st.text}</span>
                  {st.cover && <Button variant="secondary" size="sm" className="shrink-0" onClick={() => onCover(st.cover!)}>Find cover</Button>}
                </li>
              );
            })}
            {rows.length > shown.length && <li className="pt-2 text-body-sm text-(--color-text-secondary)">{rows.length - shown.length} more</li>}
          </ul>
        ) : (
          started.length > 0 && <p className="text-body-sm text-(--color-text-secondary)">Everyone whose shift has started is in.</p>
        )}
      </div>
    </CardTray>
  );
}

// ───────────────────────── Table ─────────────────────────

type Grid = { w: WeekView; outlets: Outlet[]; query: string; open: Set<string>; setOpen: (o: Set<string>) => void; onShift: (s: Shift) => void; scrolled: { x: boolean; y: boolean } };

function ScheduleTable({ w, outlets, query, open, setOpen, onShift, scrolled }: Grid) {
  const days = [...new Set(w.shifts.map((s) => s.date))].sort();
  const q = query.trim().toLowerCase();
  const hit = (text: string | null) => !!text?.toLowerCase().includes(q);
  // A search keeps the outlets that match, and opens the ones whose people do.
  const rows = outlets.flatMap((o) => {
    const shifts = w.shifts.filter((s) => s.outlet === o.name);
    const all = peopleOf(shifts);
    const found = q ? all.filter((p) => hit(p.name)) : [];
    if (q && !found.length && !hit(o.name)) return [];
    return [{ o, shifts, people: found.length ? found : all, open: open.has(o.name) || found.length > 0 }];
  });
  const managers = [...new Set(rows.map((r) => r.o.manager))].sort();
  const allOpen = rows.every((r) => r.open);
  const toggle = (name: string) => {
    const n = new Set(open);
    if (!n.delete(name)) n.add(name);
    setOpen(n);
  };

  const nameCell = nameCellOf(scrolled);
  const cell = cn(grid, "h-11 px-3 text-left align-middle tabular-nums");
  const figure = cn(cell, "text-right");
  /** How many people work that day, red where someone is missing. */
  const count = (key: string, shifts: Shift[], strong?: boolean) => {
    const on = shifts.filter((s) => !s.covered);
    const gaps = on.filter(missing).length;
    return (
      <td key={key} className={cn(cell, strong && "font-medium", gaps > 0 && !strong && cn(bad, "text-(--color-text-danger)"))}>
        {gaps ? `${on.length - gaps} of ${on.length}` : on.length}
      </td>
    );
  };
  /** A person's shift: the whole cell is the button. */
  const shift = (s: Shift, i: number) => {
    const a = reply(s);
    const text = (
      <>
        <span className={cn("block", s.status === "out" && "line-through")}>{shiftTimes(s)}</span>
        {a && <span className={cn("block", a.tone)}>{a.text}</span>}
      </>
    );
    const look = cn("flex min-h-10 w-full flex-col justify-center px-3 py-1 text-left whitespace-nowrap text-(--color-text-primary)", missing(s) && "bg-(--red-200)");
    return w.past || isOver(s) ? (
      <div key={i} className={look}>
        {text}
      </div>
    ) : (
      <button key={i} type="button" title="Change who works this shift" onClick={() => onShift(s)} className={cn(look, "cursor-pointer outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--color-focus-primary)", missing(s) ? "hover:bg-(--red-300)" : "hover:bg-(--gray-400)")}>
        {text}
      </button>
    );
  };

  const total = (key: "hours" | "cost" | "sales") => outlets.reduce((n, o) => n + o[key], 0);
  const labor = (total("cost") / (total("sales") || 1)) * 100;
  // The target is a share of sales, or dollars a month per store, which a total can't be held to.
  const over = /^[\d.]+%/.test(w.target) ? labor > parseFloat(w.target) : null;
  const inView = w.shifts.filter((s) => outlets.some((o) => o.name === s.outlet));

  return (
    <table className={cn(dataTable, "min-w-[1090px] table-fixed md:min-w-[1140px]")}>
      <thead>
        <tr className={headRowOf("[&>th]:top-0", scrolled)}>
          {/* z-[3]! so the scrolled day headers pass under it */}
          <th scope="col" className={cn(grid, "left-0 z-[3]! w-[170px] px-3 text-left font-normal md:w-[220px]", edgeOf(scrolled))}>
            <RowsHead icon={<StoreIcon aria-hidden className="size-3.5" />} label="Outlet" onExpand={rows.length ? () => setOpen(new Set(allOpen ? [] : rows.map((r) => r.o.name))) : undefined} allOpen={allOpen} />
          </th>
          {days.map((d) => (
            <th key={d} scope="col" className={cn(grid, "px-3 text-left font-normal text-(--color-text-primary)")}>
              {dayName(d, { weekday: "short" })} {dayName(d, { day: "numeric" })}
            </th>
          ))}
          <th scope="col" className={cn(grid, "w-[72px] px-3 text-right font-medium text-(--color-text-primary)")}>
            Hours
          </th>
          <th scope="col" className={cn(grid, "w-[72px] px-3 text-right font-medium text-(--color-text-primary)")}>
            Labor
          </th>
        </tr>
      </thead>
      <tbody>
        {managers.map((m) => {
          const mine = rows.filter((r) => r.o.manager === m);
          return (
            <Fragment key={m}>
              <SectionRow span={days.length + 3} title={<span className="text-body-md font-medium text-(--color-text-primary)">{m || "No manager"}</span>} end={<span className="text-(--color-text-tertiary)">{`${mine.length} ${mine.length === 1 ? "outlet" : "outlets"}`}</span>} />
              {mine.map(({ o, shifts, people, open: on }) => {
                const busy = (w.busy ?? []).filter((b) => b.outlet === o.name);
                return (
                  <Fragment key={o.name}>
                    <tr data-outlet={o.name} className={cn(rowCls, "cursor-pointer", on && strongRow)} onClick={() => toggle(o.name)}>
                      <th scope="row" className={nameCell}>
                        <LineName label={o.name} strong={on} toggle={{ open: on, onToggle: () => toggle(o.name) }} />
                      </th>
                      {days.map((d) => count(d, shifts.filter((s) => s.date === d)))}
                      <td className={figure}>{num(o.hours)}</td>
                      <td className={cn(figure, o.overTarget && cn(bad, "text-(--color-text-danger)"))}>{o.laborPct.toFixed(1)}%</td>
                    </tr>
                    {on && busy.length > 0 && !q && (
                      <tr className={cn(rowCls, "text-body-sm")}>
                        <th scope="row" className={cn(nameCell, "pl-[40px]")}>
                          <TreeGuide last={false} />
                          <span className="text-(--color-text-secondary)">Busy and quiet days</span>
                        </th>
                        {days.map((d) => {
                          // "Hyde Park, Fri, Dec 11: +1 barista, 22% busier than usual"
                          const [staff, demand] = busy.find((b) => b.date === d)?.text.split(": ")[1]?.split(", ") ?? [];
                          return (
                            <td key={d} className={cn(cell, "text-(--color-text-secondary)")}>
                              {demand && <span className="block">{demand.replace(" than usual", "")}</span>}
                              {staff && <span className="block">{staff}</span>}
                            </td>
                          );
                        })}
                        <td className={cell} />
                        <td className={cell} />
                      </tr>
                    )}
                    {on &&
                      people.map((p, i) => (
                        <tr key={p.id} className={cn(rowCls, "text-body-sm")}>
                          <th scope="row" className={cn(nameCell, "pl-[40px]")}>
                            <TreeGuide last={i === people.length - 1} />
                            <span className="block truncate">{p.name ?? "Open shifts"}</span>
                            <span className="block truncate text-(--color-text-secondary)">{ROLES[p.role]}</span>
                          </th>
                          {days.map((d) => (
                            <td key={d} className={cn(cell, "p-0")}>
                              {p.shifts.filter((s) => s.date === d).map(shift)}
                            </td>
                          ))}
                          <td className={cn(figure, "text-(--color-text-secondary)")}>{p.name && num(hoursOf(p.shifts))}</td>
                          <td className={cell} />
                        </tr>
                      ))}
                  </Fragment>
                );
              })}
            </Fragment>
          );
        })}
        {!q && outlets.length > 1 && (
          <tr className={cn(rowCls, strongRow)}>
            <th scope="row" className={nameCell}>
              <LineName label={outlets.length === w.outlets.length ? "All outlets" : `${outlets.length} outlets`} strong />
            </th>
            {days.map((d) => count(d, inView.filter((s) => s.date === d), true))}
            <td className={cn(figure, "font-medium")}>{num(total("hours"))}</td>
            <td className={cn(figure, "font-medium", over === null ? "" : over ? cn(bad, "text-(--color-text-danger)") : cn(good, "text-(--color-text-success)"))}>{labor.toFixed(1)}%</td>
          </tr>
        )}
        {!rows.length && (
          <tr>
            <td colSpan={days.length + 3} className={cn(grid, "px-4 py-10 text-center text-body-md text-(--color-text-secondary)")}>
              No outlets or people match &ldquo;{query}&rdquo;.
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

// ───────────────────────── Page ─────────────────────────

type Props = {
  d: Dashboard;
  actions?: React.ReactNode;
  /** What the chat beside it asked to see. */
  view?: string | null;
  /** A run building the schedule from a staff list the chat asked for (Schedule agent 2): until it has updated this
   *  dashboard, the last schedule isn't shown, only what the run is waiting for and doing. */
  building?: string;
};

export function ScheduleDashboard(props: Props) {
  const [initial] = useState(() => storesOf(scheduleFilter(props.view).outlets));
  const [built, setBuilt] = useState(false);
  const onBuilt = useCallback(() => setBuilt(true), []);
  if (props.building && !built) return <Building {...props} runId={props.building} onBuilt={onBuilt} />;
  return (
    <OutletUniverse stores={UNIVERSE} initial={initial}>
      <Schedule {...props} />
    </OutletUniverse>
  );
}

/** The nodes that make this dashboard, in Schedule agent 2's flow (lib/moncafe/pieces, template schedule-2). */
const BUILD_STEPS = [
  { step: "step_1", todo: "Waiting for your staff list", done: "Got your staff list" },
  { step: "step_3", todo: "Build next week's schedule", done: "Built next week's schedule" },
  { step: "step_4", todo: "Find insights", done: "Found insights" },
  { step: "step_5", todo: "Update this dashboard", done: "Updated this dashboard" },
];

function Building({ d, actions, runId, onBuilt }: Props & { runId: string; onBuilt: () => void }) {
  const [run, setRun] = useState<RunView | undefined>();
  useEffect(() => {
    let alive = true;
    const read = () =>
      mc.run(runId).then(
        (r) => {
          if (!alive) return;
          setRun(r);
          // The run is gone, failed, or has updated the dashboard: show the dashboard.
          if (!r || r.status === "failed" || r.steps.some((s) => s.name === "step_5" && s.status === "succeeded")) onBuilt();
        },
        () => alive && onBuilt(),
      );
    void read();
    const t = setInterval(read, 2_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [runId, onBuilt]);
  const status = (step: string) => run?.steps.find((s) => s.name === step)?.status;
  const current = BUILD_STEPS.find((b) => status(b.step) !== "succeeded")?.step;
  const asking = current === "step_1";
  return (
    <>
      <PageHeader
        title={d.title}
        crumb={{ label: "Dashboards", href: "/dashboards" }}
        actions={<div className="flex items-center gap-1.5">{actions}</div>}
      />
      <div className="flex flex-1 items-center justify-center p-8">
        <div className="w-full max-w-[420px]">
          <h2 className="text-subtitle-md font-medium text-(--color-text-primary)">{asking ? "No schedule yet" : "Building the schedule"}</h2>
          <p className="mt-1 text-body-md text-(--color-text-secondary)">
            {asking ? "Next week's schedule appears here once your staff list comes in. Send it in the chat or on Telegram." : "From the staff list you sent. It appears here in a few seconds."}
          </p>
          <ol className="mt-6 space-y-3">
            {BUILD_STEPS.map((b) => {
              const ok = status(b.step) === "succeeded";
              const now = b.step === current;
              return (
                <li key={b.step} className={cn("flex items-center gap-3 text-body-md", ok || now ? "text-(--color-text-primary)" : "text-(--color-text-tertiary)")}>
                  {ok ? <Check className="size-4 text-(--color-text-success)" aria-hidden /> : now ? <Loader2 className="size-4 motion-safe:animate-spin text-(--color-text-secondary)" aria-hidden /> : <Circle className="size-4" aria-hidden />}
                  {ok ? b.done : b.todo}
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </>
  );
}

const ANY: [number, number] = [0, 0];

function Schedule({ d, actions, view }: Props) {
  const scope = useOutletFilter(ANY);
  const [week, setWeek] = useState(() => scheduleFilter(view).week);
  const [query, setQuery] = useState("");
  const [seen, setSeen] = useState(view);
  if (view !== seen) {
    const f = scheduleFilter(view);
    setSeen(view);
    setWeek(f.week);
    scope.setFilter(f.outlets?.length ? setPill(NO_FILTER, "outlet", storesOf(f.outlets)) : NO_FILTER);
  }
  // Picking up to three outlets opens them.
  const picked = scope.filtered ? MONCAFE_STORES.filter((o) => scope.stores.includes(o.store)).map((o) => o.name) : null;
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [opened, setOpened] = useState("");
  const key = picked?.join("|") ?? "";
  if (key !== opened) {
    setOpened(key);
    setOpen(new Set(picked && picked.length <= 3 ? picked : []));
  }

  const { data, error, loading, reload } = useMc(() => mc.schedule(week), week, `schedule:${week ?? ""}`);
  const [shift, setShift] = useState<Shift | null>(null);
  const [inviting, setInviting] = useState(false);
  const { scrolled, table, onScroll } = useScrolled();
  // Replies arrive while the page is open.
  useEffect(() => {
    // Every 3 s for the first 5 minutes (a run filling it in beside the chat: Schedule agent 2), then every 10 s.
    const opened = Date.now();
    let last = 0;
    const t = setInterval(() => {
      const every = Date.now() - opened < 5 * 60_000 ? 3_000 : 10_000;
      if (document.visibilityState !== "visible" || Date.now() - last < every) return;
      last = Date.now();
      reload();
    }, 3_000);
    window.addEventListener(SCHEDULE_CHANGED, reload);
    return () => {
      clearInterval(t);
      window.removeEventListener(SCHEDULE_CHANGED, reload);
    };
  }, [reload]);

  const viewOutlet = (name: string) => {
    setQuery("");
    setOpen((o) => new Set(o).add(name));
    requestAnimationFrame(() => table.current?.querySelector(`[data-outlet="${CSS.escape(name)}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }));
  };

  const w = data?.week;
  const outlets = w?.outlets.filter((o) => !picked || picked.includes(o.name)) ?? [];
  const shifts = w?.shifts.filter((s) => outlets.some((o) => o.name === s.outlet)) ?? [];
  // The outlet menu shows this week's sales, not the P&L's.
  const stats = new Map(MONCAFE_STORES.map((o) => [o.store, { sales: w?.outlets.find((x) => x.name === o.name)?.sales ?? 0, appShare: 0 }]));

  return (
    <>
      <PageHeader
        title={d.title}
        crumb={{ label: "Dashboards", href: "/dashboards" }}
        actions={
          <div className="flex items-center gap-1.5">
            <ScheduleControl d={d} />
            <PinButton d={d} />
            {actions}
          </div>
        }
      />
      {!w && (
        <div className="p-4">
          {loading && <Skeleton className="h-80 w-full" />}
          {!loading && (error ? <Note title="The schedule couldn't be loaded" text={error.message} /> : <Note title="No schedule yet" text="The Schedule generation agent runs every Thursday at 8 AM. Open the agent and press Run now to build one." />)}
        </div>
      )}
      {w && data && (
        // One scroll box for both axes, as on the P&L page, so the table's header and names can stick to it.
        <div onScroll={onScroll} className="min-h-0 flex-1 overflow-auto contain-paint">
          <div className="sticky left-0 z-[4] flex flex-wrap items-center gap-2 px-4 pt-3">
            <SearchBox value={query} onChange={setQuery} label="Search outlets and people" />
            <span aria-hidden className="mx-0.5 hidden h-6 w-px bg-(--color-border-default) md:block" />
            <OutletFilters scope={{ ...scope, stats }} pills={["city", "outlet"]} panel={false} />
            <PickOne width={150} icon={CalendarDays} label="Week" hideLabel value={w.weekStart} onChange={setWeek} options={data.weeks.map((x) => ({ value: x.start, label: x.label }))} />
            {data.toInvite.length > 0 && <Button variant="secondary" className="ml-auto" onClick={() => setInviting(true)}>Invite staff</Button>}
          </div>
          {outlets.length === 0 ? (
            <div className="sticky left-0 pb-4">
              <NoOutlets scope={scope} />
            </div>
          ) : (
            <>
              <div className="sticky left-0 px-4 py-3">
                <Cards w={w} outlets={outlets} shifts={shifts} hours={picked ? null : data.hours} onCover={setShift} onView={viewOutlet} />
              </div>
              {!w.past && (
                <div className="sticky left-0 px-4 pb-3 empty:hidden">
                  <Today w={w} outlets={outlets} onCover={setShift} />
                </div>
              )}
              <section ref={table} aria-label="People working each day, by outlet">
                <ScheduleTable w={w} outlets={outlets} query={query} open={open} setOpen={setOpen} onShift={setShift} scrolled={scrolled} />
              </section>
              <p className="sticky left-0 w-fit max-w-full px-4 py-3 text-body-sm text-(--color-text-secondary)">
                {w.problems.length > 0 && `${w.problems.length} ${w.problems.length === 1 ? "row" : "rows"} in the Staff sheet couldn't be read: ${w.problems.slice(0, 3).join(". ")}. `}
                {w.past ? (
                  "Read from your Past shifts sheet."
                ) : (
                  <>
                    Shift times, pay and rules come from{" "}
                    <Link href="/restaurant?section=team" className="text-(--color-text-clickable) hover:underline">
                      My restaurant
                    </Link>
                    .
                  </>
                )}
              </p>
            </>
          )}
        </div>
      )}
      {w && shift && <ShiftDialog key={`${shift.date}|${shift.start}|${shift.person}`} week={w.weekStart} shift={shift} onClose={() => setShift(null)} />}
      {w && data && inviting && <InviteDialog week={w.weekStart} names={data.toInvite} onClose={() => setInviting(false)} />}
    </>
  );
}
