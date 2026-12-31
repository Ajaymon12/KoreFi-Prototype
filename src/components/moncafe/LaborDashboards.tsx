"use client";
// Mon' Cafe's two labor dashboards: the figures of the Labor leakage and Labor forecast flows' latest runs
// (korefi → Find Labor Leakage / Forecast Labor, stored by Update Dashboard). Laid out as the Staff schedule is
// (ScheduleDashboard, from finance/reportParts): the filter bar, three cards in a grey tray, then one grid table whose
// lines are the outlets, under their manager, days across. Leakage outlets open into their people's clock-ins; forecast
// outlets into their morning and afternoon shifts. Report only: managers decide the schedule, so nothing here changes it.
import { Fragment, useState } from "react";
import Link from "next/link";
import { Sparkles, Store as StoreIcon } from "lucide-react";
import { Button } from "@/components/shadcn/button";
import { BarRow, CardTray, LineName, RowsHead, SearchBox, SectionRow, TreeGuide, bad, edgeOf, good, grid, dataTable, headRowOf, nameCellOf, reportCard, rowCls, strongRow, useScrolled } from "@/components/finance/reportParts";
import { NoOutlets, OutletFilters, OutletUniverse, useOutletFilter } from "@/components/mvp2/OutletFilters";
import { PinButton, ScheduleControl } from "@/components/mvp3/AgentDashboard";
import { Note } from "@/components/mvp3/pageParts";
import { PageHeader } from "@/components/shell/PageHeader";
import { ROLES, timeText } from "@/lib/moncafe/knowledge";
import { MONCAFE_STORES } from "@/lib/moncafe/outlets";
import type { LaborForecast, Leakage, LeakKind, PayKind, PayrollCheck } from "@/lib/moncafe/server/labor";
import type { Dashboard } from "@/lib/mvp3/dashboards";
import { cn } from "@/lib/utils";
import { dayName } from "./scheduleText";

type Props = { d: Dashboard; actions?: React.ReactNode };

const num = (n: number) => Math.round(n).toLocaleString("en-US");
const usd = (n: number) => `${n < 0 ? "−" : ""}$${num(Math.abs(n))}`;
const short = (n: number) => (Math.abs(n) >= 1000 ? `$${(n / 1000).toFixed(1)}k` : usd(n));
const UNIVERSE = MONCAFE_STORES.map((o) => o.store);
const ANY: [number, number] = [0, 0];
const day = (iso: string) => `${dayName(iso, { weekday: "short" })} ${dayName(iso, { day: "numeric" })}`;
/** "6:07 AM" → "6:07a", so a shift fits a cell. */
const clock = (min: number) => timeText(min).replace(/:00/, "").replace(" AM", "a").replace(" PM", "p");

const { title, sub, big } = reportCard;
const card = cn(reportCard.card, "@2xl/cards:flex-1 @2xl/cards:basis-0 @max-4xl/cards:p-4");
/** The run's note, as on Telegram but without the emoji. */
const noteLines = (d: Dashboard) => (d.live?.note ?? "").split("\n").map((l) => l.replace(/^\p{Extended_Pictographic}️?\s*/u, "").trim()).filter(Boolean);

/** The page around a report: header, then the filter bar, cards and table in one scroll box. */
function Page({ d, actions, children }: Props & { children: React.ReactNode }) {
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
      {children}
    </>
  );
}

/** Outlets picked in the filter bar, and the outlet menu's figures. */
function useOutlets(sales: Map<string, number>) {
  const scope = useOutletFilter(ANY);
  const picked = scope.filtered ? MONCAFE_STORES.filter((o) => scope.stores.includes(o.store)).map((o) => o.name) : null;
  const stats = new Map(MONCAFE_STORES.map((o) => [o.store, { sales: sales.get(o.name) ?? 0, appShare: 0 }]));
  return { scope, picked, stats };
}

/** Open lines, and the ones a pick of up to three outlets opens. */
function useOpen(picked: string[] | null) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [opened, setOpened] = useState("");
  const key = picked?.join("|") ?? "";
  if (key !== opened) {
    setOpened(key);
    setOpen(new Set(picked && picked.length <= 3 ? picked : []));
  }
  const toggle = (name: string) =>
    setOpen((o) => {
      const n = new Set(o);
      if (!n.delete(name)) n.add(name);
      return n;
    });
  return { open, setOpen, toggle };
}

function Footer({ d, children }: { d: Dashboard; children: React.ReactNode }) {
  return (
    <p className="sticky left-0 w-fit max-w-full px-4 py-3 text-body-sm text-(--color-text-secondary)">
      {children}{" "}
      {d.live && (
        <Link href={d.live.href} className="text-(--color-text-clickable) hover:underline">
          Edit the agent
        </Link>
      )}
    </p>
  );
}

/** Outlets grouped under their manager, as on the Staff schedule. */
const byManager = <T extends { manager: string }>(rows: T[]) => [...new Set(rows.map((r) => r.manager))].sort().map((m) => ({ manager: m, rows: rows.filter((r) => r.manager === m) }));
const managerRow = (m: string, n: number, span: number) => <SectionRow span={span} title={<span className="text-body-md font-medium text-(--color-text-primary)">{m || "No manager"}</span>} end={<span className="text-(--color-text-tertiary)">{`${n} ${n === 1 ? "outlet" : "outlets"}`}</span>} />;

// ═════════════════════════ Labor leakage ═════════════════════════

type LOutlet = Leakage["byOutlet"][number];
type LPerson = LOutlet["people"][number];
type LShift = LPerson["shifts"][number];
const KIND: Record<LeakKind, string> = { overtime: "Overtime", clock: "Outside shifts", overstaffed: "Overstaffed", break: "No meal break", unplanned: "Not on the schedule", swap: "Swap", noshow: "No-show" };

export function LaborLeakageDashboard(props: Props) {
  return (
    <OutletUniverse stores={UNIVERSE}>
      <LeakagePage {...props} />
    </OutletUniverse>
  );
}

function LeakagePage({ d, actions }: Props) {
  const p = d.live?.data as Leakage | undefined;
  const { scope, picked, stats } = useOutlets(new Map(p?.byOutlet.map((o) => [o.outlet, o.sales]) ?? []));
  const { open, setOpen, toggle } = useOpen(picked);
  const [query, setQuery] = useState("");
  const { scrolled, table, onScroll } = useScrolled();
  // Older runs don't have the grid's figures.
  if (!p?.byOutlet[0]?.days)
    return (
      <Page d={d} actions={actions}>
        <div className="p-4">
          <Note title="The Labor leakage agent hasn't run yet" text="It runs every Monday at 8 AM. Open the agent and click Test Flow to check last week now." />
        </div>
      </Page>
    );
  const outlets = p.byOutlet.filter((o) => !picked || picked.includes(o.outlet));
  const view = (name: string) => {
    setQuery("");
    setOpen((o) => new Set(o).add(name));
    requestAnimationFrame(() => table.current?.querySelector(`[data-outlet="${CSS.escape(name)}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }));
  };
  return (
    <Page d={d} actions={actions}>
      <div onScroll={onScroll} className="min-h-0 flex-1 overflow-auto contain-paint">
        <div className="sticky left-0 z-[4] flex flex-wrap items-center gap-2 px-4 pt-3">
          <SearchBox value={query} onChange={setQuery} label="Search outlets and people" />
          <span aria-hidden className="mx-0.5 hidden h-6 w-px bg-(--color-border-default) md:block" />
          <OutletFilters scope={{ ...scope, stats }} pills={["city", "outlet"]} panel={false} />
          <span className="text-body-sm text-(--color-text-secondary)">Week of {p.weekLabel}</span>
        </div>
        {outlets.length === 0 ? (
          <div className="sticky left-0 pb-4">
            <NoOutlets scope={scope} />
          </div>
        ) : (
          <>
            <div className="sticky left-0 px-4 py-3">
              <LeakageCards d={d} p={p} outlets={outlets} all={!picked} onView={view} />
            </div>
            {p.vsSchedule && (
              <div className="sticky left-0 px-4 pb-3">
                <VsSchedule p={p} vs={p.vsSchedule} outlets={outlets} all={!picked} onView={view} />
              </div>
            )}
            <section ref={table} aria-label="Hours and leakage each day, by outlet">
              <LeakageTable p={p} outlets={outlets} query={query} open={open} toggle={toggle} setOpen={setOpen} scrolled={scrolled} />
            </section>
            <Footer d={d}>Clock-ins and meal breaks from the POS (a Google Sheet stands in for it for now), pay per role from My restaurant. A missed meal break costs the hours of pay set in My restaurant (a meal-break premium). Overtime is the extra half paid over the weekly limit. Outside shifts counts minutes more than 7 before or after a shift. Overstaffed: a day whose sales per labor hour were 15% or more below the outlet&apos;s usual.</Footer>
          </>
        )}
      </div>
    </Page>
  );
}

function LeakageCards({ d, p, outlets, all, onView }: { d: Dashboard; p: Leakage; outlets: LOutlet[]; all: boolean; onView: (outlet: string) => void }) {
  const sum = (k: "leak" | "overtime" | "clock" | "overstaffed" | "labor" | "sales" | "breakCost" | "unplanned") => outlets.reduce((n, o) => n + (o[k] ?? 0), 0);
  const leak = sum("leak");
  const items = p.attention.filter((i) => outlets.some((o) => o.outlet === i.outlet)).slice(0, 3);
  const lines = all ? noteLines(d) : [];
  // Runs before 2026-12-07 have no break or schedule costs: those bars only show when there's something in them.
  const kinds = [
    ...(["overstaffed", "clock", "overtime"] as const).map((k) => ({ k: k as LeakKind, v: sum(k) })),
    ...(sum("breakCost") ? [{ k: "break" as const, v: sum("breakCost") }] : []),
    ...(sum("unplanned") ? [{ k: "unplanned" as const, v: sum("unplanned") }] : []),
  ];
  const most = Math.max(1, ...kinds.map((x) => x.v));
  const weeks = p.weeks.slice(-4);
  const top = Math.max(1, ...weeks.map((w) => w.leak));
  const labor = (sum("labor") / (sum("sales") || 1)) * 100;
  const costly = [...outlets].sort((a, b) => b.laborPct - a.laborPct).slice(0, 4);
  return (
    <CardTray label="AI insights, leakage and labor cost" className="@2xl/cards:flex-row">
      <div className={card}>
        <div className="space-y-1">
          <p className={cn(title, "flex items-center gap-1.5")}>
            <Sparkles aria-hidden className="size-4 text-(--color-primary)" />
            AI insights
          </p>
          <p className={sub}>{leak ? <span className="text-(--color-text-danger)">{usd(leak)} more than the schedule and sales needed</span> : "Nothing cost more than the schedule"}</p>
        </div>
        {lines.length > 0 && (
          <ul className="space-y-1 text-body-sm text-(--color-text-primary)">
            {lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        )}
        <ul className="flex flex-col gap-3 @2xl/cards:@max-4xl/cards:[&>li:nth-child(3)]:hidden">
          {items.map((i) => (
            <li key={`${i.kind}|${i.who ?? ""}|${i.outlet}|${i.when}`} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5 text-body-sm">
              <div className="min-w-[150px] flex-1">
                <div className="font-medium text-(--color-text-primary)">
                  {KIND[i.kind]} · {usd(i.cost)}
                </div>
                <div className="text-(--color-text-secondary)">{i.text}</div>
              </div>
              <Button variant="ghost" size="sm" className="shrink-0" onClick={() => onView(i.outlet)}>View</Button>
            </li>
          ))}
        </ul>
      </div>

      <div className={card}>
        <div className="space-y-1">
          <p className={title}>Leakage</p>
          <p className={sub}>Week of {p.weekLabel}</p>
        </div>
        <p className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
          <span className={cn(big, leak ? "text-(--color-text-danger)" : "text-(--color-text-primary)")}>{usd(leak)}</span>
          <span className={sub}>of {usd(sum("labor"))} labor</span>
        </p>
        <ul className="space-y-2">
          {kinds.map((x) => (
            <BarRow key={x.k} name={KIND[x.k]} share={x.v / most} value={short(x.v)} bad={x.v > 0} />
          ))}
        </ul>
        {all && weeks.length > 1 && (
          <div className="mt-auto space-y-2.5">
            <p className={sub}>Each week</p>
            <ul className="flex gap-1 @4xl/cards:gap-2">
              {weeks.map((w) => (
                <li key={w.start} className="flex min-w-0 flex-1 flex-col items-center gap-1 text-body-sm">
                  <span className="text-(--color-text-primary) tabular-nums">{short(w.leak)}</span>
                  <span className="flex h-12 w-full items-end">
                    <span className="w-full rounded-small bg-(--gray-600)" style={{ height: `${(w.leak / top) * 100}%` }} />
                  </span>
                  <span className="truncate text-(--color-text-secondary)">{w.label.split("–")[0]}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className={card}>
        <div className="space-y-1">
          <p className={title}>Labor cost</p>
          <p className={sub}>Share of sales, target {p.target.text.replace(" of sales", "")}</p>
        </div>
        <p className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
          <span className={cn(big, "text-(--color-text-primary)")}>{labor.toFixed(1)}%</span>
          <span className={sub}>
            {usd(sum("labor"))} of {usd(sum("sales"))}
          </span>
        </p>
        {outlets.length > 1 && (
          <div className="mt-auto space-y-2.5">
            <p className={sub}>Highest labor cost, share of sales</p>
            <ul className="space-y-2">
              {costly.map((o) => (
                <BarRow key={o.outlet} name={o.outlet} share={o.laborPct / (costly[0].laborPct || 1)} value={`${o.laborPct.toFixed(1)}%`} bad={o.laborPct > p.target.pct} />
              ))}
            </ul>
          </div>
        )}
      </div>
    </CardTray>
  );
}

/** The schedule against the clock-ins for the week: hours, no-shows, swaps and shifts that weren't on it. */
function VsSchedule({ p, vs, outlets, all, onView }: { p: Leakage; vs: NonNullable<Leakage["vsSchedule"]>; outlets: LOutlet[]; all: boolean; onView: (outlet: string) => void }) {
  const items = vs.items.filter((i) => outlets.some((o) => o.outlet === i.outlet)).slice(0, all ? 6 : 4);
  const count = (kind: LeakKind) => vs.items.filter((i) => i.kind === kind && outlets.some((o) => o.outlet === i.outlet)).length;
  const stats = [
    { label: "Planned", value: `${num(vs.planned)} h`, show: all },
    { label: "Worked", value: `${num(vs.worked)} h`, show: all },
    { label: "No-shows", value: num(all ? vs.noShows : count("noshow")), show: true },
    { label: "Swaps", value: num(all ? vs.swaps : count("swap")), show: true },
    { label: "Not on the schedule", value: all ? `${num(vs.unplanned)} · ${usd(vs.unplannedCost)}` : num(count("unplanned")), show: true, bad: vs.unplannedCost > 0 },
  ].filter((x) => x.show);
  return (
    <section aria-label="Schedule vs what happened" className={cn(reportCard.card, "gap-3")}>
      <div className="space-y-1">
        <p className={title}>Schedule vs what happened</p>
        <p className={sub}>Week of {p.weekLabel}: the shifts on the schedule against the clock-ins</p>
      </div>
      <dl className="flex flex-wrap gap-x-8 gap-y-2">
        {stats.map((x) => (
          <div key={x.label}>
            <dt className={sub}>{x.label}</dt>
            <dd className={cn("text-subtitle-md font-medium tabular-nums", x.bad ? "text-(--color-text-danger)" : "text-(--color-text-primary)")}>{x.value}</dd>
          </div>
        ))}
      </dl>
      {items.length > 0 ? (
        <ul className="grid gap-x-6 gap-y-2 md:grid-cols-2">
          {items.map((i) => (
            <li key={`${i.kind}|${i.who ?? ""}|${i.outlet}|${i.when}`} className="flex items-start justify-between gap-3 text-body-sm">
              <div className="min-w-0">
                <div className={cn("font-medium", i.cost ? "text-(--color-text-danger)" : "text-(--color-text-primary)")}>
                  {KIND[i.kind]}
                  {i.cost ? ` · ${usd(i.cost)}` : ""}
                </div>
                <div className="text-(--color-text-secondary)">{i.text}</div>
              </div>
              <Button variant="ghost" size="sm" className="shrink-0" onClick={() => onView(i.outlet)}>View</Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-body-sm text-(--color-text-secondary)">Everyone worked the shifts on the schedule.</p>
      )}
    </section>
  );
}

/** What a clock-in cost beyond the shift, in words. */
function shiftNote(s: LShift): { text: string; leak: boolean } | null {
  if (s.stayedFor) return { text: `Stayed for ${s.stayedFor.split(" ")[0]}`, leak: false };
  if (s.noBreak) return { text: "No meal break", leak: true };
  if (s.early && s.late) return { text: `${s.early}m early, ${s.late}m late`, leak: true };
  if (s.early) return { text: `In ${s.early}m early`, leak: true };
  if (s.late) return { text: `Out ${s.late}m late`, leak: true };
  return null;
}

type LTable = { p: Leakage; outlets: LOutlet[]; query: string; open: Set<string>; toggle: (n: string) => void; setOpen: (o: Set<string>) => void; scrolled: { x: boolean; y: boolean } };

function LeakageTable({ p, outlets, query, open, toggle, setOpen, scrolled }: LTable) {
  const days = outlets[0].days.map((x) => x.date);
  const q = query.trim().toLowerCase();
  const hit = (t: string) => t.toLowerCase().includes(q);
  const rows = outlets.flatMap((o) => {
    const found = q ? o.people.filter((x) => hit(x.name)) : [];
    if (q && !found.length && !hit(o.outlet)) return [];
    return [{ ...o, shown: found.length ? found : o.people, on: open.has(o.outlet) || found.length > 0 }];
  });
  const allOpen = rows.length > 0 && rows.every((r) => r.on);
  const nameCell = nameCellOf(scrolled);
  const cell = cn(grid, "h-11 px-3 text-left align-middle tabular-nums");
  const figure = cn(cell, "text-right");
  const span = days.length + 4;
  const total = (k: "hours" | "labor" | "sales" | "leak") => outlets.reduce((n, o) => n + o[k], 0);
  const laborAll = (total("labor") / (total("sales") || 1)) * 100;

  /** An outlet's day: hours worked, red where more than the sales needed. */
  const dayCell = (x: LOutlet["days"][number], strong?: boolean) => (
    <td key={x.date} className={cn(cell, strong && "font-medium", x.overstaffed > 0 && !strong && cn(bad, "text-(--color-text-danger)"))} title={x.overstaffed ? `About ${x.extraHours} more hours than the sales needed: ${usd(x.overstaffed)}` : undefined}>
      <span className="block">{num(x.hours)} h</span>
      {x.overstaffed > 0 && !strong && <span className="block text-body-sm">+{x.extraHours} h · {usd(x.overstaffed)}</span>}
    </td>
  );

  return (
    <table className={cn(dataTable, "min-w-[1090px] table-fixed md:min-w-[1180px]")}>
      <thead>
        <tr className={headRowOf("[&>th]:top-0", scrolled)}>
          <th scope="col" className={cn(grid, "left-0 z-[3]! w-[170px] px-3 text-left font-normal md:w-[220px]", edgeOf(scrolled))}>
            <RowsHead icon={<StoreIcon aria-hidden className="size-3.5" />} label="Outlet" onExpand={rows.length ? () => setOpen(new Set(allOpen ? [] : rows.map((r) => r.outlet))) : undefined} allOpen={allOpen} />
          </th>
          {days.map((x) => (
            <th key={x} scope="col" className={cn(grid, "px-3 text-left font-normal text-(--color-text-primary)")}>
              {day(x)}
            </th>
          ))}
          <th scope="col" className={cn(grid, "w-[72px] px-3 text-right font-medium text-(--color-text-primary)")}>
            Hours
          </th>
          <th scope="col" className={cn(grid, "w-[72px] px-3 text-right font-medium text-(--color-text-primary)")}>
            Labor
          </th>
          <th scope="col" className={cn(grid, "w-[88px] px-3 text-right font-medium text-(--color-text-primary)")}>
            Leakage
          </th>
        </tr>
      </thead>
      <tbody>
        {byManager(rows).map(({ manager, rows: mine }) => (
          <Fragment key={manager}>
            {managerRow(manager, mine.length, span)}
            {mine.map((o) => (
              <Fragment key={o.outlet}>
                <tr data-outlet={o.outlet} className={cn(rowCls, "cursor-pointer", o.on && strongRow)} onClick={() => toggle(o.outlet)}>
                  <th scope="row" className={nameCell}>
                    <LineName label={o.outlet} strong={o.on} toggle={{ open: o.on, onToggle: () => toggle(o.outlet) }} />
                  </th>
                  {o.days.map((x) => dayCell(x))}
                  <td className={figure}>{num(o.hours)}</td>
                  <td className={cn(figure, o.laborPct > p.target.pct && cn(bad, "text-(--color-text-danger)"))}>{o.laborPct.toFixed(1)}%</td>
                  <td className={cn(figure, o.leak > 0 && "text-(--color-text-danger)")}>{o.leak ? usd(o.leak) : "–"}</td>
                </tr>
                {o.on &&
                  o.shown.map((x, i) => (
                    <tr key={x.name} className={cn(rowCls, "text-body-sm")}>
                      <th scope="row" className={cn(nameCell, "pl-[40px]")}>
                        <TreeGuide last={i === o.shown.length - 1} />
                        <span className="block truncate">{x.name}</span>
                        <span className="block truncate text-(--color-text-secondary)">{ROLES[x.role]}</span>
                      </th>
                      {days.map((date) => (
                        <td key={date} className={cn(cell, "p-0")}>
                          {x.shifts
                            .filter((s) => s.date === date)
                            .map((s) => {
                              const n = shiftNote(s);
                              return (
                                <div key={s.from} className={cn("flex min-h-10 flex-col justify-center px-3 py-1 whitespace-nowrap text-(--color-text-primary)", n?.leak && "bg-(--red-200)")} title={`Shift ${timeText(s.from)}–${timeText(s.to)}, clocked ${timeText(s.clockIn)}–${timeText(s.clockOut)}`}>
                                  <span className="block">
                                    {clock(s.clockIn)}–{clock(s.clockOut)}
                                  </span>
                                  {n && <span className={cn("block", n.leak ? "text-(--color-text-danger)" : "text-(--color-text-secondary)")}>{n.text}</span>}
                                </div>
                              );
                            })}
                        </td>
                      ))}
                      <td className={cn(figure, "text-(--color-text-secondary)")}>{num(x.hours)}</td>
                      <td className={cell} />
                      <td className={cn(figure, x.leak > 0 ? "text-(--color-text-danger)" : "text-(--color-text-secondary)")}>{x.leak ? usd(x.leak) : ""}</td>
                    </tr>
                  ))}
              </Fragment>
            ))}
          </Fragment>
        ))}
        {!q && outlets.length > 1 && (
          <tr className={cn(rowCls, strongRow)}>
            <th scope="row" className={nameCell}>
              <LineName label={outlets.length === p.byOutlet.length ? "All outlets" : `${outlets.length} outlets`} strong />
            </th>
            {days.map((date, i) => dayCell({ date, sales: 0, labor: 0, overstaffed: 0, extraHours: 0, hours: outlets.reduce((n, o) => n + o.days[i].hours, 0) }, true))}
            <td className={cn(figure, "font-medium")}>{num(total("hours"))}</td>
            <td className={cn(figure, "font-medium", laborAll > p.target.pct ? cn(bad, "text-(--color-text-danger)") : cn(good, "text-(--color-text-success)"))}>{laborAll.toFixed(1)}%</td>
            <td className={cn(figure, "font-medium", total("leak") > 0 && "text-(--color-text-danger)")}>{usd(total("leak"))}</td>
          </tr>
        )}
        {!rows.length && (
          <tr>
            <td colSpan={span} className={cn(grid, "px-4 py-10 text-center text-body-md text-(--color-text-secondary)")}>
              No outlets or people match &ldquo;{query}&rdquo;.
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

// ═════════════════════════ Labor forecast ═════════════════════════

type FOutlet = LaborForecast["outlets"][number];
const PART = { morning: "Morning", afternoon: "Afternoon" } as const;

export function LaborForecastDashboard(props: Props) {
  return (
    <OutletUniverse stores={UNIVERSE}>
      <ForecastPage {...props} />
    </OutletUniverse>
  );
}

function ForecastPage({ d, actions }: Props) {
  const p = d.live?.data as LaborForecast | undefined;
  const { scope, picked, stats } = useOutlets(new Map(p?.outlets.map((o) => [o.outlet, o.sales]) ?? []));
  const { open, setOpen, toggle } = useOpen(picked);
  const [query, setQuery] = useState("");
  const { scrolled, table, onScroll } = useScrolled();
  if (!p?.outlets[0] || !("manager" in p.outlets[0]))
    return (
      <Page d={d} actions={actions}>
        <div className="p-4">
          <Note title="The Labor forecast agent hasn't run yet" text="It runs every Monday at 8 AM. Open the agent and click Test Flow to forecast next week now." />
        </div>
      </Page>
    );
  const outlets = p.outlets.filter((o) => !picked || picked.includes(o.outlet));
  const view = (name: string) => {
    setQuery("");
    setOpen((o) => new Set(o).add(name));
    requestAnimationFrame(() => table.current?.querySelector(`[data-outlet="${CSS.escape(name)}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }));
  };
  return (
    <Page d={d} actions={actions}>
      <div onScroll={onScroll} className="min-h-0 flex-1 overflow-auto contain-paint">
        <div className="sticky left-0 z-[4] flex flex-wrap items-center gap-2 px-4 pt-3">
          <SearchBox value={query} onChange={setQuery} label="Search outlets" />
          <span aria-hidden className="mx-0.5 hidden h-6 w-px bg-(--color-border-default) md:block" />
          <OutletFilters scope={{ ...scope, stats }} pills={["city", "outlet"]} panel={false} />
          <span className="text-body-sm text-(--color-text-secondary)">Next week, {p.weekLabel}</span>
        </div>
        {outlets.length === 0 ? (
          <div className="sticky left-0 pb-4">
            <NoOutlets scope={scope} />
          </div>
        ) : (
          <>
            <div className="sticky left-0 px-4 py-3">
              <ForecastCards d={d} p={p} outlets={outlets} all={!picked} onView={view} />
            </div>
            {p.vsSchedule !== undefined && (
              <div className="sticky left-0 px-4 pb-3">
                <ForecastVsSchedule p={p} outlets={outlets} all={!picked} onView={view} />
              </div>
            )}
            <section ref={table} aria-label="People each shift needs, by outlet">
              <ForecastTable p={p} outlets={outlets} query={query} open={open} toggle={toggle} setOpen={setOpen} scrolled={scrolled} />
            </section>
            <Footer d={d}>Expected sales: the same weekday over the last 4 weeks, with the busy and quiet days the Schedule agent uses. People per shift: the sales per person each outlet usually has, from its clock-ins. Changes are to baristas only, never below one. Managers decide the schedule; staffing per shift is set in My restaurant.</Footer>
          </>
        )}
      </div>
    </Page>
  );
}

/** The forecast against the schedule the Schedule agent built for the week, as Labor leakage compares the clock-ins. */
function ForecastVsSchedule({ p, outlets, all, onView }: { p: LaborForecast; outlets: FOutlet[]; all: boolean; onView: (outlet: string) => void }) {
  const vs = p.vsSchedule;
  if (!vs)
    return (
      <section aria-label="Forecast vs the schedule" className={cn(reportCard.card, "gap-1")}>
        <p className={title}>Forecast vs the schedule</p>
        <p className={sub}>Next week&apos;s schedule isn&apos;t built yet. The Schedule agent builds it on Thursday, and the next run compares it here.</p>
      </section>
    );
  const mine = vs.items.filter((i) => outlets.some((o) => o.outlet === i.outlet));
  const items = mine.slice(0, all ? 6 : 4);
  const extra = all ? vs.extraCost : mine.reduce((n, i) => n + i.cost, 0);
  const stats = [
    { label: "On the schedule", value: `${num(vs.scheduledHours)} h`, show: all },
    { label: "Forecast needs", value: `${num(vs.neededHours)} h`, show: all },
    { label: "More people than needed", value: `${all ? vs.over : mine.filter((i) => i.kind === "over").length}${extra ? ` · ${usd(extra)}` : ""}`, show: true, bad: extra > 0 },
    { label: "Fewer than needed", value: num(all ? vs.short : mine.filter((i) => i.kind === "short").length), show: true, bad: (all ? vs.short : 0) > 0 },
    { label: "Unfilled shifts", value: num(vs.unfilled), show: all, bad: vs.unfilled > 0 },
  ].filter((x) => x.show);
  return (
    <section aria-label="Forecast vs the schedule" className={cn(reportCard.card, "gap-3")}>
      <div className="space-y-1">
        <p className={title}>Forecast vs the schedule</p>
        <p className={sub}>Week of {p.weekLabel}: the people on the Schedule agent&apos;s schedule against the people the forecast needs</p>
      </div>
      <dl className="flex flex-wrap gap-x-8 gap-y-2">
        {stats.map((x) => (
          <div key={x.label}>
            <dt className={sub}>{x.label}</dt>
            <dd className={cn("text-subtitle-md font-medium tabular-nums", x.bad ? "text-(--color-text-danger)" : "text-(--color-text-primary)")}>{x.value}</dd>
          </div>
        ))}
      </dl>
      {items.length > 0 ? (
        <ul className="grid gap-x-6 gap-y-2 md:grid-cols-2">
          {items.map((i) => (
            <li key={`${i.outlet}|${i.date}|${i.part}`} className="flex items-start justify-between gap-3 text-body-sm">
              <div className="min-w-0">
                <div className={cn("font-medium", i.cost ? "text-(--color-text-danger)" : "text-(--color-text-primary)")}>
                  {i.kind === "over" ? "More people than needed" : "Fewer than needed"}
                  {i.cost ? ` · ${usd(i.cost)}` : ""}
                </div>
                <div className="text-(--color-text-secondary)">{i.text}</div>
              </div>
              <Button variant="ghost" size="sm" className="shrink-0" onClick={() => onView(i.outlet)}>View</Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-body-sm text-(--color-text-secondary)">The schedule matches the forecast on every shift.</p>
      )}
    </section>
  );
}

function ForecastCards({ d, p, outlets, all, onView }: { d: Dashboard; p: LaborForecast; outlets: FOutlet[]; all: boolean; onView: (outlet: string) => void }) {
  const changes = p.changes.filter((c) => outlets.some((o) => o.outlet === c.outlet));
  const more = changes.filter((c) => c.delta > 0).length;
  const lines = all ? noteLines(d) : [];
  const sales = outlets.reduce((n, o) => n + o.sales, 0);
  const days = outlets[0].days.map((x, i) => ({ date: x.date, sales: outlets.reduce((n, o) => n + o.days[i].sales, 0) }));
  const most = Math.max(1, ...days.map((x) => x.sales));
  const cost = outlets.reduce((n, o) => n + o.neededCost, 0);
  const planned = outlets.reduce((n, o) => n + o.plannedCost, 0);
  const pct = (cost / (sales || 1)) * 100;
  const costly = [...outlets].sort((a, b) => b.laborPct - a.laborPct).slice(0, 4);
  return (
    <CardTray label="AI insights, expected sales and labor cost" className="@2xl/cards:flex-row">
      <div className={card}>
        <div className="space-y-1">
          <p className={cn(title, "flex items-center gap-1.5")}>
            <Sparkles aria-hidden className="size-4 text-(--color-primary)" />
            AI insights
          </p>
          <p className={sub}>{changes.length ? <span className="text-(--color-text-danger)">{`${changes.length} shifts to change: ${more} need one more, ${changes.length - more} one fewer`}</span> : "Your staffing fits every shift"}</p>
        </div>
        {lines.length > 0 && (
          <ul className="space-y-1 text-body-sm text-(--color-text-primary)">
            {lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        )}
        <ul className="flex flex-col gap-3 @2xl/cards:@max-4xl/cards:[&>li:nth-child(3)]:hidden">
          {changes.slice(0, 3).map((c) => (
            <li key={`${c.outlet}|${c.date}|${c.part}`} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5 text-body-sm">
              <div className="min-w-[150px] flex-1">
                <div className="font-medium text-(--color-text-primary)">
                  {c.outlet}, {day(c.date)} {c.part}
                </div>
                <div className="text-(--color-text-secondary)">
                  {c.delta > 0 ? "1 more" : "1 fewer"} barista: {c.needed} people instead of {c.planned}, for about {usd(c.sales)}
                </div>
              </div>
              <Button variant="ghost" size="sm" className="shrink-0" onClick={() => onView(c.outlet)}>View</Button>
            </li>
          ))}
        </ul>
      </div>

      <div className={card}>
        <div className="space-y-1">
          <p className={title}>Expected sales</p>
          <p className={sub}>Next week{all ? `, against ${usd(p.totals.lastWeek)} last week` : ""}</p>
        </div>
        <p className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
          <span className={cn(big, "text-(--color-text-primary)")}>{usd(sales)}</span>
          {all && <span className={sub}>Forecast {Math.round(100 - p.accuracy.off)}% accurate</span>}
        </p>
        <div className="mt-auto space-y-2.5">
          <p className={sub}>Sales each day</p>
          <ul className="flex gap-1 @4xl/cards:gap-2">
            {days.map((x) => (
              <li key={x.date} className="flex min-w-0 flex-1 flex-col items-center gap-1 text-body-sm">
                <span className="text-(--color-text-primary) tabular-nums">{short(x.sales)}</span>
                <span className="flex h-12 w-full items-end">
                  <span className="w-full rounded-small bg-(--gray-600)" style={{ height: `${(x.sales / most) * 100}%` }} />
                </span>
                <span className="text-(--color-text-secondary)">{dayName(x.date, { weekday: "short" })}</span>
              </li>
            ))}
          </ul>
          {all && <p className={sub}>Over the last 4 weeks it was off by {p.accuracy.off}% on a typical day, within 10% on {p.accuracy.within10}% of days.</p>}
        </div>
      </div>

      <div className={card}>
        <div className="space-y-1">
          <p className={title}>Labor cost</p>
          <p className={sub}>Share of expected sales, target {p.target.text.replace(" of sales", "")}</p>
        </div>
        <p className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
          <span className={cn(big, "text-(--color-text-primary)")}>{pct.toFixed(1)}%</span>
          <span className={sub}>
            {usd(cost)}, against {usd(planned)} as you staff it now
          </span>
        </p>
        {outlets.length > 1 && (
          <div className="mt-auto space-y-2.5">
            <p className={sub}>Highest labor cost, share of sales</p>
            <ul className="space-y-2">
              {costly.map((o) => (
                <BarRow key={o.outlet} name={o.outlet} share={o.laborPct / (costly[0].laborPct || 1)} value={`${o.laborPct.toFixed(1)}%`} bad={o.laborPct > p.target.pct} />
              ))}
            </ul>
          </div>
        )}
      </div>
    </CardTray>
  );
}

type FTable = { p: LaborForecast; outlets: FOutlet[]; query: string; open: Set<string>; toggle: (n: string) => void; setOpen: (o: Set<string>) => void; scrolled: { x: boolean; y: boolean } };

function ForecastTable({ p, outlets, query, open, toggle, setOpen, scrolled }: FTable) {
  const days = outlets[0].days.map((x) => x.date);
  const q = query.trim().toLowerCase();
  const rows = outlets.filter((o) => !q || o.outlet.toLowerCase().includes(q)).map((o) => ({ ...o, on: open.has(o.outlet) }));
  const allOpen = rows.length > 0 && rows.every((r) => r.on);
  const nameCell = nameCellOf(scrolled);
  const cell = cn(grid, "h-11 px-3 text-left align-middle tabular-nums");
  const figure = cn(cell, "text-right");
  const span = days.length + 4;
  const sales = outlets.reduce((n, o) => n + o.sales, 0);
  const cost = outlets.reduce((n, o) => n + o.neededCost, 0);
  const pctAll = (cost / (sales || 1)) * 100;

  /** People on a day or shift: "4", or "5 of 4" in red where the forecast needs another number. */
  const people = (needed: number, planned: number, sub: string, strong?: boolean) => (
    <>
      <span className={cn("block", strong && "font-medium")}>{needed === planned ? needed : `${needed} of ${planned}`}</span>
      <span className="block text-body-sm text-(--color-text-secondary)">{sub}</span>
    </>
  );
  const changed = (d: FOutlet["days"][number]) => d.parts.some((x) => x.needed !== x.planned);

  return (
    <table className={cn(dataTable, "min-w-[1090px] table-fixed md:min-w-[1180px]")}>
      <thead>
        <tr className={headRowOf("[&>th]:top-0", scrolled)}>
          <th scope="col" className={cn(grid, "left-0 z-[3]! w-[170px] px-3 text-left font-normal md:w-[220px]", edgeOf(scrolled))}>
            <RowsHead icon={<StoreIcon aria-hidden className="size-3.5" />} label="Outlet" onExpand={rows.length ? () => setOpen(new Set(allOpen ? [] : rows.map((r) => r.outlet))) : undefined} allOpen={allOpen} />
          </th>
          {days.map((x) => (
            <th key={x} scope="col" className={cn(grid, "px-3 text-left font-normal text-(--color-text-primary)")}>
              {day(x)}
            </th>
          ))}
          <th scope="col" className={cn(grid, "w-[88px] px-3 text-right font-medium text-(--color-text-primary)")}>
            Sales
          </th>
          <th scope="col" className={cn(grid, "w-[80px] px-3 text-right font-medium text-(--color-text-primary)")}>
            Hours
          </th>
          <th scope="col" className={cn(grid, "w-[72px] px-3 text-right font-medium text-(--color-text-primary)")}>
            Labor
          </th>
        </tr>
      </thead>
      <tbody>
        {byManager(rows).map(({ manager, rows: mine }) => (
          <Fragment key={manager}>
            {managerRow(manager, mine.length, span)}
            {mine.map((o) => (
              <Fragment key={o.outlet}>
                <tr data-outlet={o.outlet} className={cn(rowCls, "cursor-pointer", o.on && strongRow)} onClick={() => toggle(o.outlet)}>
                  <th scope="row" className={nameCell}>
                    <LineName label={o.outlet} strong={o.on} toggle={{ open: o.on, onToggle: () => toggle(o.outlet) }} />
                  </th>
                  {o.days.map((x) => {
                    const needed = x.parts.reduce((n, pt) => n + pt.needed, 0);
                    const planned = x.parts.reduce((n, pt) => n + pt.planned, 0);
                    return (
                      <td key={x.date} className={cn(cell, changed(x) && cn(bad, "[&>span:first-child]:text-(--color-text-danger)"))} title={x.parts.map((pt) => `${PART[pt.part]}: ${pt.needed} people`).join(" · ")}>
                        {people(needed, planned, short(x.sales))}
                      </td>
                    );
                  })}
                  <td className={figure}>{short(o.sales)}</td>
                  <td className={figure}>{o.neededHours === o.plannedHours ? num(o.neededHours) : `${num(o.neededHours)} of ${num(o.plannedHours)}`}</td>
                  <td className={cn(figure, o.laborPct > p.target.pct && cn(bad, "text-(--color-text-danger)"))}>{o.laborPct.toFixed(1)}%</td>
                </tr>
                {o.on &&
                  (["morning", "afternoon"] as const).map((part, i) => (
                    <tr key={part} className={cn(rowCls, "text-body-sm")}>
                      <th scope="row" className={cn(nameCell, "pl-[40px]")}>
                        <TreeGuide last={i === 1} />
                        <span className="block truncate">{PART[part]}</span>
                        <span className="block truncate text-(--color-text-secondary)">People needed</span>
                      </th>
                      {o.days.map((x) => {
                        const pt = x.parts.find((y) => y.part === part);
                        return (
                          <td key={x.date} className={cn(cell, pt && pt.needed !== pt.planned && cn("bg-(--red-200)", "[&>span:first-child]:text-(--color-text-danger)"))}>
                            {pt && people(pt.needed, pt.planned, short(pt.sales))}
                          </td>
                        );
                      })}
                      <td className={cn(figure, "text-(--color-text-secondary)")}>{short(o.days.reduce((n, x) => n + (x.parts.find((y) => y.part === part)?.sales ?? 0), 0))}</td>
                      <td className={cn(figure, "text-(--color-text-secondary)")}>{num(o.days.reduce((n, x) => n + (x.parts.find((y) => y.part === part) ? x.parts.find((y) => y.part === part)!.needed * x.parts.find((y) => y.part === part)!.hours : 0), 0))}</td>
                      <td className={cell} />
                    </tr>
                  ))}
              </Fragment>
            ))}
          </Fragment>
        ))}
        {!q && outlets.length > 1 && (
          <tr className={cn(rowCls, strongRow)}>
            <th scope="row" className={nameCell}>
              <LineName label={outlets.length === p.outlets.length ? "All outlets" : `${outlets.length} outlets`} strong />
            </th>
            {days.map((date, i) => {
              const needed = outlets.reduce((n, o) => n + o.days[i].parts.reduce((m, pt) => m + pt.needed, 0), 0);
              const planned = outlets.reduce((n, o) => n + o.days[i].parts.reduce((m, pt) => m + pt.planned, 0), 0);
              return (
                <td key={date} className={cell}>
                  {people(needed, planned, short(outlets.reduce((n, o) => n + o.days[i].sales, 0)), true)}
                </td>
              );
            })}
            <td className={cn(figure, "font-medium")}>{short(sales)}</td>
            <td className={cn(figure, "font-medium")}>{num(outlets.reduce((n, o) => n + o.neededHours, 0))}</td>
            <td className={cn(figure, "font-medium", pctAll > p.target.pct ? cn(bad, "text-(--color-text-danger)") : cn(good, "text-(--color-text-success)"))}>{pctAll.toFixed(1)}%</td>
          </tr>
        )}
        {!rows.length && (
          <tr>
            <td colSpan={span} className={cn(grid, "px-4 py-10 text-center text-body-md text-(--color-text-secondary)")}>
              No outlets match &ldquo;{query}&rdquo;.
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

// ═════════════════════════ Payroll check ═════════════════════════
// The Payroll check flow's latest run (korefi → Check Payroll): the latest pay week in the Payroll sheet against the
// clock-ins. Both sheets stand in for integrations (payroll provider, POS). Report only: nothing here changes payroll.

const PAY_KIND: Record<PayKind, string> = { overpaid: "Paid for hours not clocked", underpaid: "Clocked but not paid", ghost: "Paid with no clock-ins", missing: "Not on payroll", rate: "Pay rate differs" };
const hrs = (n: number) => `${n.toLocaleString("en-US", { maximumFractionDigits: 1 })} h`;
const rateText = (n: number | null) => (n == null ? "–" : `$${n.toFixed(2)}`);

export function PayrollCheckDashboard({ d, actions }: Props) {
  const p = d.live?.data as PayrollCheck | undefined;
  const [query, setQuery] = useState("");
  const [onlyIssues, setOnlyIssues] = useState(true);
  const { scrolled, onScroll } = useScrolled();
  if (!p?.people)
    return (
      <Page d={d} actions={actions}>
        <div className="p-4">
          <Note title="The Payroll check agent hasn't run yet" text="It runs every Friday at 8 AM, before payday. Open the agent and click Test Flow to check the latest pay week now." />
        </div>
      </Page>
    );
  const q = query.trim().toLowerCase();
  const people = p.people.filter((x) => (!onlyIssues || x.kind) && (!q || x.name.toLowerCase().includes(q) || x.outlet.toLowerCase().includes(q)));
  const lines = noteLines(d);
  const t = p.totals;
  const cell = cn(grid, "h-11 px-3 text-left align-middle tabular-nums");
  const figure = cn(cell, "text-right");
  const nameCell = nameCellOf(scrolled);
  return (
    <Page d={d} actions={actions}>
      <div onScroll={onScroll} className="min-h-0 flex-1 overflow-auto contain-paint">
        <div className="sticky left-0 z-[4] flex flex-wrap items-center gap-2 px-4 pt-3">
          <SearchBox value={query} onChange={setQuery} label="Search people and outlets" />
          <Button variant="ghost" size="sm" onClick={() => setOnlyIssues((o) => !o)}>{onlyIssues ? "Show everyone" : "Only problems"}</Button>
          <span className="text-body-sm text-(--color-text-secondary)">Pay week of {p.weekLabel}</span>
        </div>
        <div className="sticky left-0 px-4 py-3">
          <CardTray label="AI insights, pay and hours" className="@2xl/cards:flex-row">
            <div className={card}>
              <div className="space-y-1">
                <p className={cn(title, "flex items-center gap-1.5")}>
                  <Sparkles aria-hidden className="size-4 text-(--color-primary)" />
                  AI insights
                </p>
                <p className={sub}>{t.problems ? <span className="text-(--color-text-danger)">{`${t.problems} ${t.problems === 1 ? "problem" : "problems"} before payday`}</span> : "Payroll matches the clock-ins"}</p>
              </div>
              {lines.length > 0 && (
                <ul className="space-y-1 text-body-sm text-(--color-text-primary)">
                  {lines.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
              )}
              <ul className="flex flex-col gap-3">
                {p.items.slice(0, 3).map((i) => (
                  <li key={`${i.kind}|${i.name}`} className="text-body-sm">
                    <div className="font-medium text-(--color-text-primary)">
                      {PAY_KIND[i.kind]}
                      {i.cost ? ` · ${usd(i.cost)}` : i.owed ? ` · ${usd(i.owed)} owed` : ""}
                    </div>
                    <div className="text-(--color-text-secondary)">{i.text}</div>
                  </li>
                ))}
              </ul>
            </div>

            <div className={card}>
              <div className="space-y-1">
                <p className={title}>Paid extra</p>
                <p className={sub}>Hours or pay the clock-ins don&apos;t support</p>
              </div>
              <p className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
                <span className={cn(big, t.overpaid ? "text-(--color-text-danger)" : "text-(--color-text-primary)")}>{usd(t.overpaid)}</span>
                <span className={sub}>of {usd(t.payroll)} payroll</span>
              </p>
              <ul className="space-y-2">
                <BarRow name="Hours not clocked" share={t.overpaidPeople / Math.max(1, t.people)} value={`${t.overpaidPeople}`} bad={t.overpaidPeople > 0} />
                <BarRow name="No clock-ins" share={t.ghost / Math.max(1, t.people)} value={`${t.ghost}`} bad={t.ghost > 0} />
                <BarRow name="Rate differs" share={t.rate / Math.max(1, t.people)} value={`${t.rate}`} bad={t.rate > 0} />
              </ul>
            </div>

            <div className={card}>
              <div className="space-y-1">
                <p className={title}>Owed to staff</p>
                <p className={sub}>Clocked, but not paid</p>
              </div>
              <p className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
                <span className={cn(big, t.owed ? "text-(--color-text-danger)" : "text-(--color-text-primary)")}>{usd(t.owed)}</span>
                <span className={sub}>
                  {hrs(t.hoursPaid)} paid, {hrs(t.hoursClocked)} clocked
                </span>
              </p>
              <ul className="space-y-2">
                <BarRow name="Paid short" share={t.underpaidPeople / Math.max(1, t.people)} value={`${t.underpaidPeople}`} bad={t.underpaidPeople > 0} />
                <BarRow name="Not on payroll" share={t.missing / Math.max(1, t.people)} value={`${t.missing}`} bad={t.missing > 0} />
              </ul>
            </div>
          </CardTray>
        </div>
        <section aria-label="Hours paid and clocked, by person">
          <table className={cn(dataTable, "min-w-[880px] table-fixed")}>
            <thead>
              <tr className={headRowOf("[&>th]:top-0", scrolled)}>
                <th scope="col" className={cn(grid, "left-0 z-[3]! w-[200px] px-3 text-left font-normal text-(--color-text-primary)", edgeOf(scrolled))}>
                  Person
                </th>
                {["Clocked", "Paid", "Difference", "Rate", "Gross pay"].map((h) => (
                  <th key={h} scope="col" className={cn(grid, "w-[100px] px-3 text-right font-medium text-(--color-text-primary)")}>
                    {h}
                  </th>
                ))}
                <th scope="col" className={cn(grid, "px-3 text-left font-medium text-(--color-text-primary)")}>
                  Problem
                </th>
              </tr>
            </thead>
            <tbody>
              {people.map((x) => (
                <tr key={x.name} className={rowCls}>
                  <th scope="row" className={nameCell}>
                    <span className="block truncate">{x.name}</span>
                    <span className="block truncate text-body-sm text-(--color-text-secondary)">
                      {x.outlet}
                      {x.role ? ` · ${ROLES[x.role]}` : ""}
                    </span>
                  </th>
                  <td className={figure}>{hrs(x.clocked)}</td>
                  <td className={figure}>{hrs(x.paid)}</td>
                  <td className={cn(figure, Math.abs(x.diff) > 0.25 && cn(bad, "text-(--color-text-danger)"))}>{x.diff ? `${x.diff > 0 ? "+" : "−"}${hrs(Math.abs(x.diff))}` : "–"}</td>
                  <td className={cn(figure, x.expectedRate != null && Math.abs(x.rate - x.expectedRate) >= 0.01 && cn(bad, "text-(--color-text-danger)"))} title={x.expectedRate != null ? `My restaurant: ${rateText(x.expectedRate)}` : undefined}>
                    {rateText(x.rate)}
                  </td>
                  <td className={figure}>{x.gross ? usd(x.gross) : "–"}</td>
                  <td className={cn(cell, x.kind ? "text-(--color-text-danger)" : "text-(--color-text-secondary)")}>{x.kind ? PAY_KIND[x.kind] : "Matches"}</td>
                </tr>
              ))}
              {!people.length && (
                <tr>
                  <td colSpan={7} className={cn(grid, "px-4 py-10 text-center text-body-md text-(--color-text-secondary)")}>
                    {q ? `Nobody matches “${query}”.` : "Everyone's pay matches their clock-ins."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
        <Footer d={d}>Hours paid and pay rates from the payroll provider, clock-ins from the POS (each a Google Sheet for now). A difference counts when it&apos;s more than 15 minutes in the week. Rates are compared with the pay per role in My restaurant. Overtime is paid at time and a half over the weekly limit.</Footer>
      </div>
    </Page>
  );
}
