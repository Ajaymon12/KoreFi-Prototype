"use client";
// What the delivery apps paid each store. The answer first (PayoutSummary), then every store, lowest payout first, with what
// was taken off it; then what to ask the apps. The rest is folded away. A store opens in the side panel (StorePanel), from its
// row or a link (?store=). The Payout agent's dashboard.
import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowDown, ArrowRight, ArrowUp } from "lucide-react";
import { rowCls, strongRow } from "@/components/finance/reportParts";
import { Segmented } from "@/components/finance/parts";
import { PickOne } from "@/components/mvp3/controls";
import { inset } from "@/components/mvp3/pageParts";
import { addUp, before, dayRange, PAYOUT_APPS, PAYOUT_LIMIT, payoutShare, share, underLimit, weeksIn, type MoneyKey, type PayoutApp, type PayoutLine, type PayoutSums, type StorePayouts } from "@/lib/moncafe/storePayouts";
import { cn } from "@/lib/utils";
import { againstUsual } from "@/lib/moncafe/storeFindings";
import { Bar, LIMIT, PayoutSummary, unpaidIn } from "./PayoutSummary";
import { SmallCharges, ToAsk } from "./StoreChecks";
import { StorePage, useStoreFilters } from "./StorePage";
import { StorePanel } from "./StorePanel";
import { FromSales, WeekByWeek } from "./StorePayoutTables";
import { count, FigureTable, num, pct, quiet, upDown, usd } from "./storePayoutParts";

/** `apps`: each app's payout next to the others. `costs`: what was taken off between sales and payout. `orders`: orders, what one pays, and sales against usual. */
type View = "costs" | "apps";
type ColKey = MoneyKey | "payout" | "usual" | PayoutApp;
type Col = { key: ColKey; label: string };
/** Payout comes first in both: it's what a store is judged on, and on a phone the later columns are off screen. */
const PAYOUT: Col = { key: "payout", label: "Paid to store" };
const COLS: Record<View, Col[]> = {
  costs: [PAYOUT, { key: "sales", label: "Sales" }, { key: "promos", label: "Promos" }, { key: "commission", label: "Commission" }, { key: "ads", label: "Ads" }, { key: "usual", label: "Sales against usual" }],
  apps: [PAYOUT, ...PAYOUT_APPS.map((a) => ({ key: a, label: a })), { key: "sales", label: "Sales" }],
};
const isApp = (k: string): k is PayoutApp => (PAYOUT_APPS as readonly string[]).includes(k);
type SortKey = ColKey | "store";
type Sort = { key: SortKey; up: boolean };
/** Lowest payout first. */
const WORST: Sort = { key: "payout", up: true };
export type Row = { store: string; franchise: boolean | null; now: PayoutSums; was: PayoutSums | null; /** Every day there is, for the weeks. */ lines: PayoutLine[]; /** The period's. */ nowLines: PayoutLine[]; /** Sales against the same weekdays just before. */ usual: number | null };

const within = (l: PayoutLine, p: { from: string; to: string }) => l.date >= p.from && l.date <= p.to;
const ofApp = (lines: PayoutLine[], a: PayoutApp) => addUp(lines.filter((l) => l.app === a));
const valueOf = (r: Row, k: Exclude<SortKey, "store">) => (k === "usual" ? r.usual : k === "payout" ? payoutShare(r.now) : isApp(k) ? payoutShare(ofApp(r.nowLines, k)) : Math.abs(r.now[k]));
/** Rows without a figure in that column go last either way. */
function inOrder(a: Row, b: Row, { key, up }: Sort) {
  if (key === "store") return a.store.localeCompare(b.store) * (up ? 1 : -1);
  const [x, y] = [valueOf(a, key), valueOf(b, key)];
  return x === null || y === null ? Number(x === null) - Number(y === null) : (x - y) * (up ? 1 : -1);
}

export function StorePayoutsDashboard({ data }: { data: StorePayouts }) {
  const { period, group, stores, filters } = useStoreFilters(data);
  const [app, setApp] = useState<PayoutApp | "all">("all");
  const [picked, setView] = useState<View>("costs");
  const [sort, setSort] = useState<Sort>(WORST);
  const [open, setOpen] = useState<string | null>(useSearchParams().get("store"));

  // One app has nothing to go beside, so it shows its costs.
  const view = app !== "all" && picked === "apps" ? "costs" : picked;
  const cols = COLS[view];
  const sorted = sort.key === "store" || cols.some((c) => c.key === sort.key) ? sort : WORST;
  const prev = before(period, data.from);
  const lines = useMemo(() => data.lines.filter((l) => app === "all" || l.app === app), [data, app]);

  const rows = data.stores
    .filter((s) => stores.has(s.name))
    .map((s): Row => {
      const mine = lines.filter((l) => l.store === s.name);
      const nowLines = mine.filter((l) => within(l, period));
      return { store: s.name, franchise: s.franchise, lines: mine, nowLines, now: addUp(nowLines), was: prev && addUp(mine.filter((l) => within(l, prev))), usual: againstUsual(mine, period.from, period.to, data.from) };
    })
    .filter((r) => r.now.orders > 0 || r.now.paid !== 0)
    .sort((a, b) => inOrder(a, b, sorted));
  const at = rows.findIndex((r) => r.store === open);
  const total = addUp(rows.map((r) => r.now));
  const was = prev && addUp(rows.flatMap((r) => (r.was ? [r.was] : [])));
  const under = rows.filter((r) => underLimit(payoutShare(r.now))).length;
  const days = prev && `the ${Math.round((Date.parse(period.to) - Date.parse(period.from)) / 86_400_000) + 1} days before`;

  const inRows = new Set(rows.map((r) => r.store));
  const usualAll = againstUsual(lines.filter((l) => inRows.has(l.store)), period.from, period.to, data.from);
  // DoorDash's only, so not with another app picked.
  const owed = app === "all" || app === "DoorDash" ? unpaidIn(data, period.from, period.to, (x) => inRows.has(x)) : 0;

  return (
    <StorePage
      title="Store payouts"
      filters={
        <>
          {filters}
          <PickOne<PayoutApp | "all"> raised label="Delivery app" hideLabel value={app} onChange={setApp} options={[{ value: "all", label: "All apps" }, ...PAYOUT_APPS.map((a) => ({ value: a, label: a }))]} />
        </>
      }
    >
          {rows.length === 0 ? (
            <p className="py-10 text-center text-body-md text-(--color-text-secondary)">No orders here for these choices. Try another app, period or group of stores.</p>
          ) : (
            <div className="flex flex-col gap-6">
              <PayoutSummary lines={rows.flatMap((r) => r.nowLines)} every={lines.filter((l) => inRows.has(l.store))} period={period} from={data.from} to={data.to} was={was} days={days} owed={owed} />

              <section aria-labelledby="stores-h" className="space-y-3">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h2 id="stores-h" className="text-[20px] leading-7 text-(--color-text-primary)">Store by store</h2>
                    <p className="text-body-md text-(--color-text-secondary)">{under ? <><span className="font-medium text-(--color-text-danger)">{under} of {rows.length}</span> were paid under {LIMIT} of their sales. Lowest first.</> : `Every store was paid ${LIMIT} of its sales or more.`}</p>
                  </div>
                  {app === "all" && <Segmented<View> label="Columns" value={view} onChange={setView} options={[{ key: "costs", label: "By cost" }, { key: "apps", label: "By app" }]} />}
                </div>
                <FigureTable
                  label="Store by store"
                  head={(name) => (
                    <>
                      <SortHead k="store" label="Store" sort={sorted} onSort={setSort} className={name} />
                      {cols.map((c) => <SortHead key={c.key} k={c.key} label={c.label} sort={sorted} onSort={setSort} />)}
                      <th scope="col" className={cn(num, arrowCell)}><span className="sr-only">Details</span></th>
                    </>
                  )}
                >
                  {(name) => (
                    <>
                      {rows.length > 1 && (
                        <tr className={cn(rowCls, strongRow)}>
                          <th scope="row" className={cn(name, "font-medium")}>All {rows.length} stores</th>
                          <Figures s={total} lines={rows.flatMap((r) => r.nowLines)} cols={cols} usual={usualAll} />
                          <td className={cn(num, arrowCell, "bg-(--gray-200) group-hover/row:bg-(--gray-300)")} />
                        </tr>
                      )}
                      {rows.map((r) => {
                        const on = open === r.store;
                        return (
                          <tr key={r.store} onClick={() => setOpen(on ? null : r.store)} className={cn(rowCls, "cursor-pointer", on && "[&>*]:bg-(--color-neutral-light)")}>
                            <th scope="row" className={cn(name, "font-medium")}>
                              {r.store}
                              {r.franchise && group === "all" && <span className={cn(quiet, "block font-normal")}>Franchise</span>}
                            </th>
                            <Figures s={r.now} lines={r.nowLines} cols={cols} usual={r.usual} />
                            <td className={cn(num, arrowCell)}>
                              <button type="button" aria-label={`${r.store}, details`} title="Details" aria-expanded={on} onClick={(e) => { e.stopPropagation(); setOpen(on ? null : r.store); }} className={cn("grid size-9 place-items-center text-(--color-text-secondary) hover:text-(--color-text-primary)", inset)}>
                                <ArrowRight aria-hidden className="size-4" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </>
                  )}
                </FigureTable>
                <p className={quiet}>The line on each bar is {LIMIT}. Sales against usual compares with the same weekdays in the 4 weeks before, without holidays; red is 20% down or more.</p>
              </section>

              {at >= 0 && (
                <StorePanel
                  row={rows[at]}
                  all={total}
                  period={period}
                  weeks={weeksIn(data.from, data.to)}
                  channels={data.checks?.channels?.store === rows[at].store ? data.checks.channels.days : undefined}
                  place={`${at + 1} of ${rows.length}`}
                  onClose={() => setOpen(null)}
                  onPrev={at > 0 ? () => setOpen(rows[at - 1].store) : undefined}
                  onNext={at < rows.length - 1 ? () => setOpen(rows[at + 1].store) : undefined}
                />
              )}

              <ToAsk data={data} about="payouts" />
              <section aria-labelledby="more-h" className="space-y-3">
                <h2 id="more-h" className="text-subtitle-lg font-normal text-(--color-text-primary)">More detail</h2>
                <div className="kf-surface overflow-hidden">
                  <FromSales lines={rows.flatMap((r) => r.nowLines)} owed={owed} />
                  <WeekByWeek lines={lines.filter((l) => inRows.has(l.store))} period={period} from={data.from} to={data.to} />
                  <SmallCharges data={data} />
                </div>
              </section>

              <div className="space-y-1 [&>p]:text-body-sm [&>p]:text-(--color-text-secondary)">
                <p>Payout % is the share of sales the app paid the store, after commission, promos, ads, refunds and other fees. Sales are before tax and discounts. Promos are the discounts the store paid for, with the apps&apos; fees for running them.</p>
                <p>From the DoorDash, Uber Eats and Grubhub payout reports, {dayRange(data.from, data.to)}. {owed > 0 ? "DoorDash hadn't paid for its newest orders when they were made." : "The newest orders may not have been paid out yet."}</p>
              </div>
            </div>
          )}
    </StorePage>
  );
}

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

/** The last column: opens the store's panel, and stays in view while the figures scroll sideways. */
const arrowCell = "sticky right-0 w-9 bg-(--color-background-secondary) p-0 shadow-[-1px_0_0_var(--gray-400)] group-hover/row:bg-(--gray-200)";

/** A row's figures: the dollars, with their share of sales under them. Payout is the other way round, since the share is what's judged. */
function Figures({ s, lines, cols, usual = null }: { s: PayoutSums; lines: PayoutLine[]; cols: Col[]; usual?: number | null }) {
  return cols.map((c) => {
    const app = isApp(c.key) ? ofApp(lines, c.key) : null;
    const [top, under, bad] =
      c.key === "payout"
        ? [pct(payoutShare(s)), usd(s.paid), underLimit(payoutShare(s))]
        : app
          ? [pct(payoutShare(app)), app.sales > 0 ? usd(app.paid) : null, underLimit(payoutShare(app))]
          : c.key === "usual"
            ? // 20% down is worth a look; less than that is a normal week.
              [upDown(usual), null, usual !== null && Math.round(usual * 100) <= -20]
            : c.key === "sales"
              ? [usd(s.sales), `${count(s.orders)} orders`, false]
              : [usd(s[c.key as MoneyKey]), pct(share(Math.abs(s[c.key as MoneyKey]), s)), false];
    return (
      <td key={c.key} className={cn(num, "py-2")}>
        <span className="flex items-center justify-end gap-4">
          {c.key === "payout" && <Bar of={payoutShare(s) ?? 0} at={PAYOUT_LIMIT} className="hidden w-20 sm:block" />}
          <span className={cn(c.key === "payout" && "min-w-14")}>
            <span className={cn("block", c.key === "payout" && "text-body-lg font-medium", bad && "text-(--color-text-danger)")}>
              {top}
              {bad && c.key !== "usual" && <span className="sr-only">, under {LIMIT}</span>}
            </span>
            {under && <span className={cn("block", quiet)}>{under}</span>}
          </span>
        </span>
      </td>
    );
  });
}
