"use client";
// Two tables under the stores: how sales become a payout in each app, and each store's payout week by week.
import { addUp, dayRange, PAYOUT_APPS, PAYOUT_LIMIT, payoutShare, periodsFor, share, underLimit, weeksIn, type MoneyKey, type PayoutLine, type PayoutSums, type Period } from "@/lib/moncafe/storePayouts";
import { count, Fold, pct, PlainTable, quiet, usd } from "./storePayoutParts";

const STEPS: { key: MoneyKey; label: string }[] = [
  { key: "promos", label: "Promos" },
  { key: "commission", label: "Commission" },
  { key: "ads", label: "Ads" },
  { key: "refunds", label: "Refunds and errors" },
  { key: "other", label: "Other" },
];

export function FromSales({ lines, owed }: { lines: PayoutLine[]; owed: number }) {
  const apps = PAYOUT_APPS.map((a) => ({ a, s: addUp(lines.filter((l) => l.app === a)) })).filter((x) => x.s.sales > 0);
  const cols = [...(apps.length > 1 ? [{ id: "All apps", s: addUp(lines) }] : []), ...apps.map((x) => ({ id: x.a as string, s: x.s }))];
  const row = (label: string, of: (s: PayoutSums) => number, strong?: boolean) => ({ key: label, name: label, strong, cells: cols.map((c) => ({ v: usd(of(c.s)), sub: pct(share(of(c.s), c.s)) })) });
  return (
    <Fold title="From sales to payout, app by app" note="Every cost between a sale and what you're paid">
      <PlainTable
        label="From sales to payout"
        first=""
        cols={cols.map((c) => c.id)}
        rows={[
          { key: "sales", name: "Sales", cells: cols.map((c) => ({ v: usd(c.s.sales), sub: `${count(c.s.orders)} orders` })) },
          ...STEPS.map((x) => row(x.label, (s) => s[x.key])),
          row("Taken off in all", (s) => s.paid - s.sales),
          row("Paid to stores", (s) => s.paid, true),
        ]}
      />
      {Math.round(owed / 100) > 0 && <p className={quiet}>DoorDash hadn&apos;t paid {usd(owed)} of this when the reports were made. It pays weekly, so the newest days are paid next.</p>}
    </Fold>
  );
}

/** The four weeks up to the period's end, or the months when a month or everything is picked. */
export function WeekByWeek({ lines, period, from, to }: { lines: PayoutLine[]; period: Period; from: string; to: string }) {
  const months = period.id === "all" || /^\d{4}-\d\d$/.test(period.id);
  const spans = months
    ? periodsFor(from, to).filter((p) => /^\d{4}-\d\d$/.test(p.id)).reverse()
    : weeksIn(from, to).filter((w) => w.to <= period.to).slice(-4).map((w) => ({ ...w, id: w.from, label: dayRange(w.from, w.to) }));
  if (spans.length < 2) return null;
  const of = (store?: string) => spans.map((w) => addUp(lines.filter((l) => (!store || l.store === store) && l.date >= w.from && l.date <= w.to)));
  const last = (s: PayoutSums[]) => payoutShare(s.at(-1)!) ?? 2;
  const stores = [...new Set(lines.map((l) => l.store))].map((store) => ({ store, s: of(store) })).sort((a, b) => last(a.s) - last(b.s));
  const cells = (s: PayoutSums[]) => s.map((x) => ({ v: pct(payoutShare(x)), sub: usd(x.paid), bad: underLimit(payoutShare(x)) }));
  return (
    <Fold title={months ? "Payout %, month by month" : "Payout %, week by week"} note="Which stores are low every time, and which had one bad patch">
      <PlainTable label={months ? "Payout % month by month" : "Payout % week by week"} first="Store" cols={spans.map((w) => w.label)} rows={[...stores.map((x) => ({ key: x.store, name: x.store, cells: cells(x.s) })), { key: "all", name: `All ${stores.length} stores`, strong: true, cells: cells(of()) }]} />
      <p className={quiet}>Red is under {PAYOUT_LIMIT * 100}%. A store that&apos;s red in every column has a lasting problem, not one bad {months ? "month" : "week"}.</p>
    </Fold>
  );
}
