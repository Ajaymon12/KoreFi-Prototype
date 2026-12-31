"use client";
// What the delivery apps paid each store: every store at once, lowest payout first, with the apps side by side; then one
// store cost by cost and week by week. DoorDash's offers follow (DoorDashOffers).
import { Fragment, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, CalendarDays, Store } from "lucide-react";
import { Section, Trend } from "@/components/moncafe/board/blocks";
import { CardTray, reportCard, rowCls, strongRow } from "@/components/finance/reportParts";
import { Segmented } from "@/components/finance/parts";
import { PickOne } from "@/components/mvp3/controls";
import { inset, ShowAs, type Unit } from "@/components/mvp3/pageParts";
import { PageHeader } from "@/components/shell/PageHeader";
import { AppName } from "@/components/ui/ReportTable";
import { addUp, before, dayRange, PAYOUT_APPS, PAYOUT_LIMIT, payoutShare, periodsFor, share, underLimit, weeksIn, type MoneyKey, type PayoutApp, type PayoutLine, type PayoutSums, type StorePayouts } from "@/lib/moncafe/storePayouts";
import { cn } from "@/lib/utils";
import { DoorDashOffers } from "./DoorDashOffers";
import { FigureTable, num, pct, quiet, StoreToggle, usd } from "./storePayoutParts";

const SOURCE: Record<PayoutApp, string> = { DoorDash: "doordash", "Uber Eats": "ubereats", Grubhub: "grubhub" };
const LIMIT = `${PAYOUT_LIMIT * 100}%`;

/** `apps`: each app's payout next to the others. `costs`: what was taken off between sales and payout. */
type View = "apps" | "costs";
type ColKey = MoneyKey | "payout" | PayoutApp;
type Col = { key: ColKey; label: string };
/** Payout comes first in both: it's what a store is judged on, and on a phone the later columns are off screen. */
const PAYOUT: Col = { key: "payout", label: "Payout %" };
const COLS: Record<View, Col[]> = {
  apps: [PAYOUT, ...PAYOUT_APPS.map((a) => ({ key: a, label: a })), { key: "sales", label: "Sales" }, { key: "paid", label: "Paid to store" }],
  costs: [
    PAYOUT,
    { key: "sales", label: "Sales" },
    { key: "commission", label: "Commission" },
    { key: "promos", label: "Promos" },
    { key: "ads", label: "Ads" },
    { key: "refunds", label: "Refunds" },
    { key: "other", label: "Other" },
    { key: "paid", label: "Paid to store" },
  ],
};
const COSTS = COLS.costs.filter((c): c is { key: MoneyKey; label: string } => !["payout", "sales", "paid"].includes(c.key));
const isApp = (k: string): k is PayoutApp => (PAYOUT_APPS as readonly string[]).includes(k);
type SortKey = ColKey | "store";
type Sort = { key: SortKey; up: boolean };
/** Lowest payout first. */
const WORST: Sort = { key: "payout", up: true };
type Group = "all" | "corporate" | "franchise";
type Row = { store: string; franchise: boolean | null; now: PayoutSums; was: PayoutSums | null; /** Every day there is, for the weeks. */ lines: PayoutLine[]; /** The period's. */ nowLines: PayoutLine[] };

const within = (l: PayoutLine, p: { from: string; to: string }) => l.date >= p.from && l.date <= p.to;
const ofApp = (lines: PayoutLine[], a: PayoutApp) => addUp(lines.filter((l) => l.app === a));
const valueOf = (r: Row, k: Exclude<SortKey, "store">) => (k === "payout" ? payoutShare(r.now) : isApp(k) ? payoutShare(ofApp(r.nowLines, k)) : Math.abs(r.now[k]));
/** Rows without a figure in that column go last either way. */
function inOrder(a: Row, b: Row, { key, up }: Sort) {
  if (key === "store") return a.store.localeCompare(b.store) * (up ? 1 : -1);
  const [x, y] = [valueOf(a, key), valueOf(b, key)];
  return x === null || y === null ? Number(x === null) - Number(y === null) : (x - y) * (up ? 1 : -1);
}

export function StorePayoutsDashboard({ data }: { data: StorePayouts }) {
  const periods = useMemo(() => periodsFor(data.from, data.to), [data]);
  const [periodId, setPeriod] = useState(periods[0].id);
  const [app, setApp] = useState<PayoutApp | "all">("all");
  const [group, setGroup] = useState<Group>("all");
  const [unit, setUnit] = useState<Unit>("usd");
  const [picked, setView] = useState<View>("apps");
  const [sort, setSort] = useState<Sort>(WORST);
  const [open, setOpen] = useState<string | null>(null);

  // One app has nothing to go beside, so it shows its costs.
  const view = app === "all" ? picked : "costs";
  const cols = COLS[view];
  const sorted = sort.key === "store" || cols.some((c) => c.key === sort.key) ? sort : WORST;
  const period = periods.find((p) => p.id === periodId) ?? periods[0];
  const prev = before(period, data.from);
  const lines = useMemo(() => data.lines.filter((l) => app === "all" || l.app === app), [data, app]);
  const kinds = data.stores.some((s) => s.franchise) && data.stores.some((s) => s.franchise === false);

  const rows = data.stores
    .filter((s) => group === "all" || s.franchise === (group === "franchise"))
    .map((s): Row => {
      const mine = lines.filter((l) => l.store === s.name);
      const nowLines = mine.filter((l) => within(l, period));
      return { store: s.name, franchise: s.franchise, lines: mine, nowLines, now: addUp(nowLines), was: prev && addUp(mine.filter((l) => within(l, prev))) };
    })
    .filter((r) => r.now.orders > 0 || r.now.paid !== 0)
    .sort((a, b) => inOrder(a, b, sorted));
  const total = addUp(rows.map((r) => r.now));
  const was = prev && addUp(rows.flatMap((r) => (r.was ? [r.was] : [])));
  const payout = payoutShare(total);
  const payoutWas = was && payoutShare(was);
  const under = rows.filter((r) => underLimit(payoutShare(r.now)));
  const lowest = [...under].sort((a, b) => inOrder(a, b, WORST))[0];
  const days = prev && `the ${Math.round((Date.parse(period.to) - Date.parse(period.from)) / 86_400_000) + 1} days before`;
  const versus = (now: number, then: number | undefined) => (days && then ? `${change(now, then)} on ${days}` : dayRange(period.from, period.to));

  const inRows = new Set(rows.map((r) => r.store));
  const trend = weeksIn(data.from, data.to).flatMap((w) => payoutShare(addUp(lines.filter((l) => inRows.has(l.store) && within(l, w)))) ?? []);
  const moved = payout !== null && payoutWas != null ? Math.round(payout * 1000) - Math.round(payoutWas * 1000) : null;

  return (
    <>
      <PageHeader title="Store payouts" />
      <div className="relative min-h-0 flex-1 overflow-y-auto">
        <div className="flex flex-col gap-4 px-4 pt-4 pb-6 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <PickOne raised icon={CalendarDays} label="Period" hideLabel value={period.id} onChange={setPeriod} options={periods.map((p) => ({ value: p.id, label: p.label }))} />
            {kinds && (
              <PickOne<Group>
                raised
                icon={Store}
                label="Stores"
                hideLabel
                value={group}
                onChange={setGroup}
                options={[
                  { value: "all", label: "All stores" },
                  { value: "corporate", label: "Corporate stores" },
                  { value: "franchise", label: "Franchise stores" },
                ]}
              />
            )}
            <PickOne<PayoutApp | "all"> raised label="Delivery app" hideLabel value={app} onChange={setApp} options={[{ value: "all", label: "All apps" }, ...PAYOUT_APPS.map((a) => ({ value: a, label: a }))]} />
          </div>

          {rows.length === 0 ? (
            <p className="py-10 text-center text-body-md text-(--color-text-secondary)">No orders here for these choices. Try another app, period or group of stores.</p>
          ) : (
            <div className="flex flex-col gap-6">
              <section aria-label="Payout %" className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
                <div>
                  <p className="text-body-lg text-(--color-text-secondary)">Your stores were paid, {dayRange(period.from, period.to)}</p>
                  <p className="text-[44px] leading-[52px] font-normal text-(--color-text-primary) tabular-nums">{pct(payout)}</p>
                  <p className="flex flex-wrap gap-x-3 text-body-md text-(--color-text-secondary)">
                    <span>of {usd(total.sales)} in app sales</span>
                    {moved !== null && days && (
                      <span className={moved < 0 ? "text-(--red-1100)" : moved > 0 ? "text-(--green-1100)" : undefined}>{moved ? `${moved < 0 ? "Down" : "Up"} from ${pct(payoutWas ?? null)} in ${days}` : `Same as ${days}`}</span>
                    )}
                  </p>
                </div>
                {trend.length > 1 && (
                  <div className="space-y-1.5 pr-1.5">
                    <Trend points={trend} label={`Payout % each week, from ${pct(trend[0])} to ${pct(trend[trend.length - 1])}`} title={`${trend.length} weeks: ${pct(Math.min(...trend))} to ${pct(Math.max(...trend))}`} />
                    <p className={quiet}>Payout %, last {trend.length} weeks</p>
                  </div>
                )}
              </section>

              <CardTray label="Key figures" className="@xl/cards:flex-row">
                {[
                  { label: `Stores paid under ${LIMIT}`, value: `${under.length} of ${rows.length}`, note: lowest ? `Lowest: ${lowest.store}` : "None need a closer look", bad: under.length > 0 },
                  { label: "Paid to stores", value: usd(total.paid), note: versus(total.paid, was?.paid) },
                  { label: "Sales", value: usd(total.sales), note: versus(total.sales, was?.sales) },
                ].map((f) => (
                  <div key={f.label} className={cn(reportCard.card, "gap-1 @xl/cards:flex-1 @xl/cards:basis-0 @max-4xl/cards:p-4")}>
                    <p className={reportCard.title}>{f.label}</p>
                    <p className={cn(reportCard.big, f.bad && "text-(--color-text-danger)")}>{f.value}</p>
                    <p className={reportCard.sub}>{f.note}</p>
                  </div>
                ))}
              </CardTray>

              <Section
                title="By store"
                action={
                  <div className="flex flex-wrap items-center gap-2">
                    {view === "costs" && <ShowAs value={unit} onChange={setUnit} />}
                    {app === "all" && <Segmented<View> label="Columns" value={view} onChange={setView} options={[{ key: "apps", label: "By app" }, { key: "costs", label: "By cost" }]} />}
                  </div>
                }
              >
                <FigureTable
                  label="By store"
                  head={(name) => (
                    <>
                      <SortHead k="store" label="Store" sort={sorted} onSort={setSort} className={name} />
                      {cols.map((c) => <SortHead key={c.key} k={c.key} label={c.label} sort={sorted} onSort={setSort} />)}
                    </>
                  )}
                >
                  {(name) => (
                    <>
                      {rows.map((r) => {
                        const on = open === r.store;
                        return (
                          <Fragment key={r.store}>
                            <tr className={rowCls}>
                              <th scope="row" className={cn(name, "p-0")}>
                                <StoreToggle open={on} onToggle={() => setOpen(on ? null : r.store)} name={r.store} sub={r.franchise && group === "all" ? "Franchise" : undefined} />
                              </th>
                              <Figures s={r.now} lines={r.nowLines} cols={cols} unit={unit} />
                            </tr>
                            {on && <Detail r={r} name={name} view={view} unit={unit} oneApp={app !== "all"} from={data.from} to={data.to} />}
                          </Fragment>
                        );
                      })}
                      <tr className={cn(rowCls, strongRow)}>
                        <th scope="row" className={cn(name, "font-medium")}>{rows.length === 1 ? "1 store" : `All ${rows.length} stores`}</th>
                        <Figures s={total} lines={rows.flatMap((r) => r.nowLines)} cols={cols} unit={unit} strong />
                      </tr>
                    </>
                  )}
                </FigureTable>
              </Section>

              {data.offers.length > 0 && (app === "all" || app === "DoorDash") && <DoorDashOffers lines={data.offers.filter((l) => l.date >= period.from && l.date <= period.to && inRows.has(l.store))} />}

              <div className="space-y-1 [&>p]:text-body-sm [&>p]:text-(--color-text-secondary)">
                <p>Payout % is the share of sales the app paid the store, after commission, promos, ads, refunds and other fees. Sales are before tax and discounts. Promos are the discounts the store paid for.</p>
                <p>From the DoorDash, Uber Eats and Grubhub payout reports, {dayRange(data.from, data.to)}. The newest orders may not have been paid out yet.</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

const change = (now: number, then: number) => {
  const c = now / then - 1;
  return Math.abs(c) < 0.0005 ? "No change" : `${c > 0 ? "Up" : "Down"} ${Math.abs(c * 100).toFixed(1)}%`;
};

function SortHead({ k, label, sort, onSort, className }: { k: SortKey; label: string; sort: Sort; onSort: (s: Sort) => void; /** The names' column. */ className?: string }) {
  const on = sort.key === k;
  const Arrow = sort.up ? ArrowUp : ArrowDown;
  return (
    <th scope="col" aria-sort={on ? (sort.up ? "ascending" : "descending") : "none"} className={cn(className ?? num, "p-0 font-normal text-(--color-text-secondary)")}>
      <button type="button" onClick={() => onSort({ key: k, up: on ? !sort.up : k === "store" || k === "payout" || isApp(k) })} className={cn("inline-flex h-9 w-full items-center gap-1 px-3 hover:text-(--color-text-primary)", !className && "justify-end", on && "text-(--color-text-primary)", inset)}>
        {label}
        {on && <Arrow aria-hidden className="size-3.5" />}
      </button>
    </th>
  );
}

/** A row's figures. Payouts are always a share; the costs follow $ or %. */
function Figures({ s, lines, cols, unit, strong }: { s: PayoutSums; lines: PayoutLine[]; cols: Col[]; unit: Unit; strong?: boolean }) {
  const payout = payoutShare(s);
  return cols.map((c) => (
    <td key={c.key} className={cn(num, (strong || c.key === "payout") && "font-medium")}>
      {isApp(c.key) ? (
        pct(payoutShare(ofApp(lines, c.key)))
      ) : c.key !== "payout" ? (
        unit === "usd" || c.key === "sales" || cols === COLS.apps ? usd(s[c.key]) : pct(share(s[c.key], s))
      ) : (
        <span className={underLimit(payout) ? "text-(--color-text-danger)" : undefined}>
          {pct(payout)}
          {underLimit(payout) && <span className="sr-only">, under {LIMIT}</span>}
        </span>
      )}
    </td>
  ));
}

/** One store: what each app took (or each app's costs), then week by week. */
function Detail({ r, name, view, unit, oneApp, from, to }: { r: Row; /** The name cell's style. */ name: string; view: View; unit: Unit; oneApp: boolean; from: string; to: string }) {
  const apps = PAYOUT_APPS.map((a) => ({ a, lines: r.nowLines.filter((l) => l.app === a) })).map((x) => ({ ...x, s: addUp(x.lines) })).filter((x) => x.s.orders > 0 || x.s.paid !== 0);
  const weeks = weeksIn(from, to).map((w) => ({ ...w, s: addUp(r.lines.filter((l) => within(l, w))) }));
  const most = Math.max(...weeks.map((w) => w.s.paid), 1);
  return (
    <>
      {view === "apps" &&
        COSTS.map(({ key, label }) => (
          <tr key={key} className={rowCls}>
            <th scope="row" className={cn(name, "pl-[34px] text-(--color-text-secondary)")}>{label}</th>
            <td className={num}>{pct(share(r.now[key], r.now))}</td>
            {PAYOUT_APPS.map((a) => {
              const s = ofApp(r.nowLines, a);
              return <td key={a} className={num}>{pct(share(s[key], s))}</td>;
            })}
            <td className={num} />
            <td className={num}>{usd(r.now[key])}</td>
          </tr>
        ))}
      {view === "costs" && !oneApp &&
        apps.map(({ a, s, lines }) => (
          <tr key={a} className={rowCls}>
            <th scope="row" className={cn(name, "pl-[34px]")}>
              <AppName source={SOURCE[a]} name={a} />
            </th>
            <Figures s={s} lines={lines} cols={COLS.costs} unit={unit} />
          </tr>
        ))}
      <tr>
        <td colSpan={COLS[view].length + 1} className="border-b p-0">
          <div className="sticky left-0 w-[calc(100cqw-2px)] overflow-x-auto px-3 pt-3 pb-4 pl-9">
            <div className="mb-2 text-body-sm text-(--color-text-secondary)">{r.store}, paid each week and the payout %</div>
            <ol className="flex min-w-max gap-2">
              {weeks.map((w) => {
                const payout = payoutShare(w.s);
                return (
                  <li key={w.from} className="flex w-[74px] flex-col items-center gap-1 text-body-sm tabular-nums">
                    <span className="font-medium">{usd(w.s.paid)}</span>
                    <span aria-hidden className="flex h-16 w-full items-end">
                      <span className="w-full rounded-small bg-(--color-neutral-light)" style={{ height: `${Math.max(3, (Math.max(0, w.s.paid) / most) * 100)}%` }} />
                    </span>
                    <span className={underLimit(payout) ? "font-medium text-(--color-text-danger)" : ""}>{pct(payout)}</span>
                    <span className="text-(--color-text-secondary)">{dayRange(w.from, w.from)}</span>
                  </li>
                );
              })}
            </ol>
          </div>
        </td>
      </tr>
    </>
  );
}
