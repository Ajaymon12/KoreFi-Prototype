"use client";
// What the delivery apps paid each store: every store at once, worst first, then one store by app and by week.
import { Fragment, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ChevronRight } from "lucide-react";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/shadcn/table";
import { PickOne } from "@/components/mvp3/controls";
import { TableCard } from "@/components/mvp3/dashboardParts";
import { inset, Section, ShowAs, StatTiles, type Unit } from "@/components/mvp3/pageParts";
import { AppName } from "@/components/ui/ReportTable";
import { addUp, appCut, before, CUT_LIMIT, dayRange, overLimit, PAYOUT_APPS, periodsFor, share, weeksIn, type MoneyKey, type PayoutApp, type PayoutLine, type PayoutSums, type StorePayouts } from "@/lib/moncafe/storePayouts";
import { cn } from "@/lib/utils";

const SOURCE: Record<PayoutApp, string> = { DoorDash: "doordash", "Uber Eats": "ubereats", Grubhub: "grubhub" };
const LIMIT = `${CUT_LIMIT * 100}%`;

/** "$1,234", with a real minus sign. */
const usd = (cents: number) => `${Math.round(cents / 100) < 0 ? "−" : ""}$${Math.abs(Math.round(cents / 100)).toLocaleString("en-US")}`;
const pct = (n: number | null) => (n === null ? "–" : `${Math.abs(n * 100) < 0.05 ? "" : n < 0 ? "−" : ""}${Math.abs(n * 100).toFixed(1)}%`);

type Col = { key: MoneyKey | "cut"; label: string };
/** The app cut comes first: it's what a store is judged on, and on a phone the later columns are off screen. */
const COLS: Col[] = [
  { key: "cut", label: "App cut" },
  { key: "sales", label: "Sales" },
  { key: "commission", label: "Commission" },
  { key: "promos", label: "Promos" },
  { key: "ads", label: "Ads" },
  { key: "refunds", label: "Refunds" },
  { key: "other", label: "Other" },
  { key: "paid", label: "Paid to store" },
];
type SortKey = Col["key"] | "store";
type Group = "all" | "corporate" | "franchise";
type Row = { store: string; franchise: boolean | null; now: PayoutSums; was: PayoutSums | null; lines: PayoutLine[] };

const within = (l: PayoutLine, p: { from: string; to: string }) => l.date >= p.from && l.date <= p.to;
const valueOf = (r: Row, k: SortKey) => (k === "store" ? 0 : k === "cut" ? (appCut(r.now) ?? -1) : Math.abs(r.now[k]));

export function StorePayoutsDashboard({ data }: { data: StorePayouts }) {
  const periods = useMemo(() => periodsFor(data.from, data.to), [data]);
  const [periodId, setPeriod] = useState(periods[0].id);
  const [app, setApp] = useState<PayoutApp | "all">("all");
  const [group, setGroup] = useState<Group>("all");
  const [unit, setUnit] = useState<Unit>("usd");
  const [sort, setSort] = useState<{ key: SortKey; up: boolean }>({ key: "cut", up: false });
  const [open, setOpen] = useState<string | null>(null);

  const period = periods.find((p) => p.id === periodId) ?? periods[0];
  const prev = before(period, data.from);
  const lines = useMemo(() => data.lines.filter((l) => app === "all" || l.app === app), [data, app]);
  const kinds = data.stores.some((s) => s.franchise) && data.stores.some((s) => s.franchise === false);

  const rows = data.stores
    .filter((s) => group === "all" || s.franchise === (group === "franchise"))
    .map((s): Row => {
      const mine = lines.filter((l) => l.store === s.name);
      return { store: s.name, franchise: s.franchise, lines: mine, now: addUp(mine.filter((l) => within(l, period))), was: prev && addUp(mine.filter((l) => within(l, prev))) };
    })
    .filter((r) => r.now.orders > 0 || r.now.paid !== 0)
    .sort((a, b) => (sort.key === "store" ? a.store.localeCompare(b.store) : valueOf(a, sort.key) - valueOf(b, sort.key)) * (sort.up ? 1 : -1));
  const total = addUp(rows.map((r) => r.now));
  const was = prev && addUp(rows.flatMap((r) => (r.was ? [r.was] : [])));
  const cut = appCut(total);
  const cutWas = was && appCut(was);
  const over = rows.filter((r) => overLimit(appCut(r.now)));
  const days = prev && `the ${Math.round((Date.parse(period.to) - Date.parse(period.from)) / 86_400_000) + 1} days before`;
  const versus = (now: number, then: number | undefined) => (days && then ? `${change(now, then)} on ${days}` : dayRange(period.from, period.to));

  return (
    <div className="mx-auto w-full max-w-[1180px] space-y-6 px-4 pt-6 pb-14 sm:px-8">
      <header>
        <h1 className="text-page-title font-medium text-(--color-text-primary)">Store payouts</h1>
        <p className="mt-1 text-body-md text-(--color-text-secondary)">What the delivery apps paid each store, {dayRange(period.from, period.to)}</p>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <PickOne label="Period" hideLabel value={period.id} onChange={setPeriod} options={periods.map((p) => ({ value: p.id, label: p.label }))} />
        <PickOne<PayoutApp | "all"> label="Delivery app" hideLabel value={app} onChange={setApp} options={[{ value: "all", label: "All apps" }, ...PAYOUT_APPS.map((a) => ({ value: a, label: a }))]} />
        {kinds && (
          <PickOne<Group>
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
      </div>

      {rows.length === 0 ? (
        <p className="py-10 text-center text-body-md text-(--color-text-secondary)">No orders here for these choices. Try another app, period or group of stores.</p>
      ) : (
        <>
          <StatTiles
            stats={[
              { label: `Stores with an app cut over ${LIMIT}`, value: `${over.length} of ${rows.length}`, sub: over.length ? `Highest: ${[...over].sort((a, b) => appCut(b.now)! - appCut(a.now)!)[0].store}` : "None need a closer look", tone: over.length ? "danger" : undefined },
              { label: "App cut", value: pct(cut), sub: cut !== null && cutWas != null && days ? `${pct(cutWas)} in ${days}` : "of sales, before tax" },
              { label: "Sales", value: usd(total.sales), sub: versus(total.sales, was?.sales) },
              { label: "Paid to stores", value: usd(total.paid), sub: versus(total.paid, was?.paid) },
            ]}
          />

          <Section id="stores" title="Every store" aside={<ShowAs value={unit} onChange={setUnit} />}>
            <TableCard>
              {/* A store's weeks are as wide as what shows of the table (100cqw), so opening one never widens it. */}
              <div className="@container">
              <Table className="text-body-md">
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <SortHead k="store" label="Store" sort={sort} onSort={setSort} first />
                    {COLS.map((c) => (
                      <SortHead key={c.key} k={c.key} label={c.label} sort={sort} onSort={setSort} />
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => {
                    const on = open === r.store;
                    return (
                      <Fragment key={r.store}>
                        <TableRow className="hover:bg-transparent has-aria-expanded:bg-transparent">
                          <TableCell className={cn(first, "p-0!")}>
                            <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : r.store)} className={cn("flex min-h-12 w-full items-center gap-2 px-3 text-left", inset)}>
                              <ChevronRight aria-hidden className={cn("size-4 shrink-0 text-(--color-text-tertiary) transition-transform", on && "rotate-90")} />
                              <span className="min-w-0">
                                <span className="block font-medium">{r.store}</span>
                                {r.franchise && group === "all" && <span className="block text-body-sm text-(--color-text-secondary)">Franchise</span>}
                              </span>
                            </button>
                          </TableCell>
                          <Figures s={r.now} unit={unit} />
                        </TableRow>
                        {on && <Detail r={r} period={period} unit={unit} oneApp={app !== "all"} from={data.from} to={data.to} />}
                      </Fragment>
                    );
                  })}
                </TableBody>
                <TableFooter>
                  <TableRow className="hover:bg-transparent">
                    <TableCell className={cn(first, "bg-(--color-neutral-lightest)")}>{rows.length === 1 ? "1 store" : `All ${rows.length} stores`}</TableCell>
                    <Figures s={total} unit={unit} />
                  </TableRow>
                </TableFooter>
              </Table>
              </div>
            </TableCard>
          </Section>

          <div className="space-y-1 px-3 text-body-sm text-(--color-text-secondary)">
            <p>App cut is the share of sales that didn&apos;t reach the store: commission, promos, ads, refunds and other fees. Sales are before tax and discounts. Promos are the discounts the store paid for.</p>
            <p>
              From the DoorDash, Uber Eats and Grubhub payout reports, {dayRange(data.from, data.to)}. The newest orders may not have been paid out yet.
            </p>
          </div>
        </>
      )}
    </div>
  );
}

const first = "sticky left-0 z-10 min-w-40 bg-(--color-background-secondary)";
const change = (now: number, then: number) => {
  const c = now / then - 1;
  return Math.abs(c) < 0.0005 ? "No change" : `${c > 0 ? "Up" : "Down"} ${Math.abs(c * 100).toFixed(1)}%`;
};

function SortHead({ k, label, sort, onSort, first: isFirst }: { k: SortKey; label: string; sort: { key: SortKey; up: boolean }; onSort: (s: { key: SortKey; up: boolean }) => void; first?: boolean }) {
  const on = sort.key === k;
  const Arrow = sort.up ? ArrowUp : ArrowDown;
  return (
    <TableHead aria-sort={on ? (sort.up ? "ascending" : "descending") : "none"} className={cn("p-0!", isFirst ? first : "text-right")}>
      <button type="button" onClick={() => onSort({ key: k, up: on ? !sort.up : k === "store" })} className={cn("inline-flex h-10 w-full items-center gap-1 px-3 hover:text-(--color-text-primary)", !isFirst && "justify-end", on && "text-(--color-text-primary)", inset)}>
        {label}
        {on && <Arrow aria-hidden className="size-3.5" />}
      </button>
    </TableHead>
  );
}

/** A row's figures. The app cut is always a share; the rest follow $ or %. */
function Figures({ s, unit }: { s: PayoutSums; unit: Unit }) {
  const cut = appCut(s);
  return COLS.map((c) => (
    <TableCell key={c.key} className="text-right tabular-nums">
      {c.key !== "cut" ? (
        unit === "usd" || c.key === "sales" ? usd(s[c.key]) : pct(share(s[c.key], s))
      ) : overLimit(cut) ? (
        <span className="inline-flex items-center justify-end gap-1.5 font-medium text-(--color-text-danger)">
          <span className="text-body-sm font-normal">Over {LIMIT}</span>
          {pct(cut)}
        </span>
      ) : (
        pct(cut)
      )}
    </TableCell>
  ));
}

/** One store: each app, then week by week. */
function Detail({ r, period, unit, oneApp, from, to }: { r: Row; period: { from: string; to: string }; unit: Unit; oneApp: boolean; from: string; to: string }) {
  const apps = PAYOUT_APPS.map((a) => ({ a, s: addUp(r.lines.filter((l) => l.app === a && within(l, period))) })).filter((x) => x.s.orders > 0 || x.s.paid !== 0);
  const weeks = weeksIn(from, to).map((w) => ({ ...w, s: addUp(r.lines.filter((l) => within(l, w))) }));
  const most = Math.max(...weeks.map((w) => w.s.paid), 1);
  return (
    <>
      {!oneApp &&
        apps.map(({ a, s }) => (
          <TableRow key={a} className="hover:bg-transparent">
            <TableCell className={cn(first, "pl-9!")}>
              <AppName source={SOURCE[a]} name={a} />
            </TableCell>
            <Figures s={s} unit={unit} />
          </TableRow>
        ))}
      <TableRow className="hover:bg-transparent">
        <TableCell colSpan={COLS.length + 1} className="p-0!">
          <div className="sticky left-0 w-[100cqw] overflow-x-auto px-3 pt-3 pb-4 pl-9">
            <div className="mb-2 text-body-sm text-(--color-text-secondary)">{r.store}, paid each week and the app cut</div>
            <ol className="flex min-w-max gap-2">
              {weeks.map((w) => {
                const cut = appCut(w.s);
                return (
                  <li key={w.from} className="flex w-[74px] flex-col items-center gap-1 text-body-sm tabular-nums">
                    <span className="font-medium">{usd(w.s.paid)}</span>
                    <span aria-hidden className="flex h-16 w-full items-end">
                      <span className="w-full rounded-small bg-(--color-neutral-light)" style={{ height: `${Math.max(3, (Math.max(0, w.s.paid) / most) * 100)}%` }} />
                    </span>
                    <span className={overLimit(cut) ? "font-medium text-(--color-text-danger)" : ""}>{pct(cut)} cut</span>
                    <span className="text-(--color-text-secondary)">{dayRange(w.from, w.from)}</span>
                  </li>
                );
              })}
            </ol>
          </div>
        </TableCell>
      </TableRow>
    </>
  );
}
