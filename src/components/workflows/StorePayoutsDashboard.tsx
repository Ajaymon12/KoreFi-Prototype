"use client";
// Payout reconciliation, the Payout agent's dashboard: three cards (PayoutCards), then every store, lowest payout first. "Show each app"
// puts the apps side by side. A store opens in the side panel (StorePanel), from its row or a link (?store=).
import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { grid, rowCls, strongRow } from "@/components/finance/reportParts";
import { inset } from "@/components/mvp3/pageParts";
import { Switch } from "@/components/shadcn/switch";
import { againstUsual } from "@/lib/moncafe/storeFindings";
import { addUp, before, PAYOUT_APPS, payoutShare, share, underLimit, weeksIn, type PayoutApp, type PayoutLine, type PayoutSums, type StorePayouts } from "@/lib/moncafe/storePayouts";
import { cn } from "@/lib/utils";
import { PayoutCards } from "./PayoutCards";
import { StorePage, useStoreFilters } from "./StorePage";
import { AppLabel, farDown, OrdersPanel, StorePanel } from "./StorePanel";
import { count, FigureTable, num, pct, quiet, red, SortHead, upDown, usd, usd2, type Sort } from "./storePayoutParts";

type Key = "store" | "sales" | "promos" | "commission" | "ads" | "payout" | "each" | "usual" | `${PayoutApp}|${"sales" | "payout" | "each"}`;
/** Lowest payout first. */
const WORST: Sort<Key> = { key: "payout", up: true };
export type Row = { store: string; franchise: boolean | null; now: PayoutSums; /** Every day there is, for the weeks. */ lines: PayoutLine[]; /** The period's. */ nowLines: PayoutLine[]; /** Sales against the same weekdays just before. */ usual: number | null };

const within = (l: PayoutLine, p: { from: string; to: string }) => l.date >= p.from && l.date <= p.to;
const perOrder = (s: PayoutSums) => (s.orders > 0 ? s.paid / s.orders : null);
const part = (s: PayoutSums, k: string) => (k === "sales" ? s.sales : k === "payout" ? payoutShare(s) : perOrder(s));
function valueOf(r: Row, k: Exclude<Key, "store">) {
  if (k.includes("|")) {
    const [app, x] = k.split("|");
    const s = addUp(r.nowLines.filter((l) => l.app === app));
    return s.sales > 0 ? part(s, x) : null;
  }
  return k === "usual" ? r.usual : k === "promos" || k === "commission" || k === "ads" ? Math.abs(r.now[k]) : part(r.now, k);
}
/** Rows without a figure in that column go last either way. */
function inOrder(a: Row, b: Row, { key, up }: Sort<Key>) {
  if (key === "store") return a.store.localeCompare(b.store) * (up ? 1 : -1);
  const [x, y] = [valueOf(a, key), valueOf(b, key)];
  return x === null || y === null ? Number(x === null) - Number(y === null) : (x - y) * (up ? 1 : -1);
}

const ORDERS = "orders";

export function StorePayoutsDashboard({ data }: { data: StorePayouts }) {
  const { period, stores, app, filters, appFilter } = useStoreFilters(data, true);
  const [each, setEach] = useState(false);
  const [sort, setSort] = useState<Sort<Key>>(WORST);
  /** A store's name, or the orders checked against the POS. */
  const linked = useSearchParams().get("store");
  const [open, setOpen] = useState<{ store: string } | typeof ORDERS | null>(linked ? { store: linked } : null);

  // One app has nothing to go beside.
  const byApp = each && app === "all";
  const sorted = sort.key.includes("|") !== byApp && sort.key.includes("|") ? WORST : sort;
  const prev = before(period, data.from);
  const lines = useMemo(() => data.lines.filter((l) => app === "all" || l.app === app), [data, app]);
  const rows = data.stores
    .filter((s) => stores.has(s.name))
    .map((s): Row => {
      const mine = lines.filter((l) => l.store === s.name);
      const nowLines = mine.filter((l) => within(l, period));
      return { store: s.name, franchise: s.franchise, lines: mine, nowLines, now: addUp(nowLines), usual: againstUsual(mine, period.from, period.to, data.from) };
    })
    .filter((r) => r.now.orders > 0 || r.now.paid !== 0)
    .sort((a, b) => inOrder(a, b, sorted));
  const inRows = new Set(rows.map((r) => r.store));
  const shown = rows.flatMap((r) => r.nowLines);
  const kept = lines.filter((l) => inRows.has(l.store));
  const at = open && open !== ORDERS ? rows.findIndex((r) => r.store === open.store) : -1;
  // DoorDash's only, so not with another app picked.
  const owed = app === "all" || app === "DoorDash" ? (data.extras?.unpaid ?? []).filter((x) => inRows.has(x.store) && x.date >= period.from && x.date <= period.to).reduce((n, x) => n + x.amount, 0) : 0;
  const inPos = data.checks?.inPos && app === "all" && inRows.has(data.checks.inPos.store) ? data.checks.inPos : undefined;
  // Beside an open panel, what the apps took is in the panel.
  const costs = !open;
  const go = (n: number) => rows[n] && (() => setOpen({ store: rows[n].store }));
  const head = { sort: sorted, onSort: setSort };
  const apps = PAYOUT_APPS.filter((a) => shown.some((l) => l.app === a));

  return (
    <StorePage
      title="Payout reconciliation"
      filters={
        <>
          {filters}
          {appFilter}
          {app === "all" && (
            <label className="kf-button ml-auto flex h-9 cursor-pointer items-center gap-2 rounded-medium px-3 text-body-md text-(--color-text-primary)">
              Show each app
              <Switch checked={each} onCheckedChange={setEach} className="data-[state=checked]:bg-(--color-primary)" />
            </label>
          )}
        </>
      }
    >
      {rows.length === 0 ? (
        <p className="py-10 text-center text-body-md text-(--color-text-secondary)">No orders here for these choices. Try another app, period or group of stores.</p>
      ) : (
        <>
          <PayoutCards lines={shown} was={prev && addUp(kept.filter((l) => within(l, prev)))} owed={owed} inPos={inPos} onOrders={() => setOpen(open === ORDERS ? null : ORDERS)} />
          <h2 className="text-body-lg text-(--color-text-primary)">Stores</h2>
          <FigureTable
            label="Stores"
            tight={byApp}
            over={
              byApp
                ? (name) => (
                    <>
                      <th className={name} />
                      {apps.map((a) => <th key={a} scope="colgroup" colSpan={3} className={cn(grid, "px-3 font-normal text-(--color-text-primary)")}><span className="flex justify-center"><AppLabel app={a} /></span></th>)}
                      <th scope="colgroup" colSpan={3} className={cn(grid, "px-3 text-left font-normal")}>All apps</th>
                      <th className={arrowCell} />
                    </>
                  )
                : undefined
            }
            head={(name) => (
              <>
                <SortHead<Key> k="store" label="Store" low className={name} {...head} />
                {byApp ? (
                  [...apps.map((a) => `${a}|` as const), "" as const].flatMap((a) => [
                    <SortHead<Key> key={`${a}sales`} k={`${a}sales` as Key} label="App sales" {...head} />,
                    <SortHead<Key> key={`${a}payout`} k={`${a}payout` as Key} label="Paid to you" low {...head} />,
                    <SortHead<Key> key={`${a}each`} k={`${a}each` as Key} label="Per order" low {...head} />,
                  ])
                ) : (
                  <>
                    <SortHead<Key> k="sales" label="App sales" {...head} />
                    {costs && <><SortHead<Key> k="promos" label="Offers" {...head} /><SortHead<Key> k="commission" label="Commission" {...head} /><SortHead<Key> k="ads" label="Ads" {...head} /></>}
                    <SortHead<Key> k="payout" label="Paid to you" low {...head} />
                    <SortHead<Key> k="each" label="Payout per order" low {...head} />
                    <SortHead<Key> k="usual" label="Sales against usual" low {...head} />
                  </>
                )}
                <th scope="col" className={arrowCell}><span className="sr-only">Details</span></th>
              </>
            )}
          >
            {(name) => {
              const figures = (ls: PayoutLine[], s: PayoutSums, usual: number | null) =>
                byApp ? [...apps.map((a) => addUp(ls.filter((l) => l.app === a))), s].map((x, i) => <Three key={i} s={x} />) : <Figures s={s} usual={usual} costs={costs} />;
              return (
                <>
                  {rows.length > 1 && (
                    <tr className={cn(rowCls, strongRow, "font-medium")}>
                      <th scope="row" className={cn(name, "font-medium")}>All {rows.length} stores</th>
                      {figures(shown, addUp(shown), againstUsual(kept, period.from, period.to, data.from))}
                      <td className={cn(arrowCell, "bg-(--gray-200)")} />
                    </tr>
                  )}
                  {rows.map((r, i) => (
                    <tr key={r.store} onClick={() => setOpen(at === i ? null : { store: r.store })} className={cn(rowCls, "cursor-pointer", at === i && "[&>*]:bg-(--brand-200)")}>
                      <th scope="row" className={name}>{r.store}</th>
                      {figures(r.nowLines, r.now, r.usual)}
                      <OpenCell label={r.store} on={at === i} onOpen={() => setOpen(at === i ? null : { store: r.store })} />
                    </tr>
                  ))}
                </>
              );
            }}
          </FigureTable>
          {at >= 0 && <StorePanel row={rows[at]} every={shown} period={period} weeks={weeksIn(data.from, data.to)} checks={data.checks} onClose={() => setOpen(null)} onPrev={go(at - 1)} onNext={go(at + 1)} />}
          {open === ORDERS && inPos && <OrdersPanel inPos={inPos} payouts={data.checks?.payouts} others={data.stores.length - 1} from={data.from} to={data.to} onClose={() => setOpen(null)} />}
        </>
      )}
    </StorePage>
  );
}

/** The last column: opens the row, and stays in view while the figures scroll sideways. */
export const arrowCell = cn(grid, "sticky right-0 w-10 bg-(--color-background-secondary) p-0 group-hover/row:bg-(--gray-200)");
export function OpenCell({ label, on, onOpen }: { label: string; on: boolean; onOpen: () => void }) {
  return (
    <td className={arrowCell}>
      <button type="button" aria-label={`${label}, details`} aria-expanded={on} onClick={(e) => { e.stopPropagation(); onOpen(); }} className={cn("mx-auto grid size-9 place-items-center text-(--color-text-secondary) hover:text-(--color-text-primary)", inset)}>
        <ChevronRight aria-hidden className="size-4" />
      </button>
    </td>
  );
}

/** A figure with a quiet one under it. */
export function Two({ top, under, bad }: { top: string; under?: string | null; bad?: boolean }) {
  return (
    <td className={cn(num, "py-2")}>
      <span className={cn("block", bad && red)}>{top}{bad && <span className="sr-only">, low</span>}</span>
      {under && <span className={cn("block font-normal", quiet)}>{under}</span>}
    </td>
  );
}
function Three({ s }: { s: PayoutSums }) {
  if (!s.orders && !s.sales) return <><td className={num}>–</td><td className={num}>–</td><td className={num}>–</td></>;
  const each = perOrder(s);
  return (
    <>
      <Two top={usd(s.sales)} under={`${count(s.orders)} orders`} />
      <Two top={pct(payoutShare(s))} under={usd(s.paid)} bad={underLimit(payoutShare(s))} />
      <Two top={each === null ? "–" : usd2(each)} />
    </>
  );
}
function Figures({ s, usual, costs }: { s: PayoutSums; usual: number | null; costs: boolean }) {
  const each = perOrder(s);
  return (
    <>
      <Two top={usd(s.sales)} under={`${count(s.orders)} orders`} />
      {costs && (["promos", "commission", "ads"] as const).map((k) => <Two key={k} top={usd(s[k])} under={pct(share(-s[k], s))} />)}
      <Two top={pct(payoutShare(s))} under={usd(s.paid)} bad={underLimit(payoutShare(s))} />
      <Two top={each === null ? "–" : usd2(each)} />
      <Two top={upDown(usual)} bad={farDown(usual)} />
    </>
  );
}
