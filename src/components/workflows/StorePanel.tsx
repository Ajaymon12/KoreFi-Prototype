"use client";
// One store, in the shared side panel: its figures, what it loses most on, what each app took, every channel when its POS orders are here, then every week.
import { DetailDrawer, DetailList } from "@/components/ui/DetailDrawer";
import { addUp, dayRange, PAYOUT_APPS, payoutShare, share, underLimit, type Checks, type MoneyKey, type PayoutSums } from "@/lib/moncafe/storePayouts";
import { cn } from "@/lib/utils";
import type { Row } from "./StorePayoutsDashboard";
import { count, pct, quiet, upDown, usd, usd2 } from "./storePayoutParts";

const COSTS: { key: MoneyKey; label: string }[] = [
  { key: "commission", label: "Commission" },
  { key: "promos", label: "Promos" },
  { key: "ads", label: "Ads" },
  { key: "refunds", label: "Refunds" },
  { key: "other", label: "Other" },
];
const red = "text-(--color-text-danger)";
const cell = "py-2 pl-3 text-right whitespace-nowrap tabular-nums";

export function StorePanel({ row, all, period, weeks, place, channels = [], ...nav }: { row: Row; /** Every store shown, to compare with. */ all: PayoutSums; period: { from: string; to: string }; weeks: { from: string; to: string }[]; place: string; /** Its Toast orders. */ channels?: NonNullable<Checks["channels"]>["days"]; onClose: () => void; onPrev?: () => void; onNext?: () => void }) {
  const s = row.now;
  const payout = payoutShare(s);
  const apps = PAYOUT_APPS.map((app) => ({ app: app as string, s: addUp(row.nowLines.filter((l) => l.app === app)) })).filter((x) => x.s.sales > 0);
  const cols = apps.length > 1 ? [{ app: "All", s }, ...apps] : apps;
  const byWeek = weeks.map((w) => ({ ...w, s: addUp(row.lines.filter((l) => l.date >= w.from && l.date <= w.to)) })).reverse();
  const most = Math.max(...byWeek.map((w) => w.s.paid), 1);
  const inPeriod = channels.filter((d) => d.date >= period.from && d.date <= period.to);
  const byChannel = [...Map.groupBy(inPeriod, (d) => d.channel)].map(([name, ds]) => ({ name, orders: ds.reduce((n, d) => n + d.orders, 0), sales: ds.reduce((n, d) => n + d.sales, 0) })).sort((a, b) => b.sales - a.sales);
  const allChannels = byChannel.reduce((n, c) => n + c.sales, 0);
  // Costs are negative, so the lowest gap is where this store gives up the most against the others.
  const worst = COSTS.map((c) => ({ ...c, gap: (share(s[c.key], s) ?? 0) - (share(all[c.key], all) ?? 0) })).sort((a, b) => a.gap - b.gap)[0];

  return (
    <DetailDrawer open {...nav} bar={place} eyebrow={row.franchise ? "Franchise store" : "Store"} title={row.store} meta={dayRange(period.from, period.to)}>
      <DetailList
        rows={[
          { label: "Payout %", value: <span className={underLimit(payout) ? red : undefined}>{pct(payout)}</span> },
          { label: "Paid to store", value: usd(s.paid) },
          { label: "Sales", value: usd(s.sales) },
          { label: "Sales against usual", value: upDown(row.usual) },
          { label: "Orders", value: count(s.orders) },
          { label: "Paid per order", value: s.orders > 0 ? usd2(s.paid / s.orders) : "–" },
        ]}
      />
      {worst.gap <= -0.005 && (
        <section>
          <h3 className="mb-1.5 text-body-sm text-(--color-text-secondary)">Biggest difference from all stores</h3>
          <p className="text-body-md text-(--color-text-primary)">{worst.label}: {pct(Math.abs(share(s[worst.key], s) ?? 0))} of sales here, {pct(Math.abs(share(all[worst.key], all) ?? 0))} across all stores.</p>
        </section>
      )}
      <section>
        <h3 className="mb-1.5 text-body-sm text-(--color-text-secondary)">What each app took, as a share of sales</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-body-md text-(--color-text-primary)">
            <thead>
              <tr className="text-body-sm text-(--color-text-secondary)">
                <td />
                {cols.map((c) => <th key={c.app} scope="col" className={cn(cell, "font-normal")}>{c.app}</th>)}
              </tr>
            </thead>
            <tbody className="[&>tr]:border-t [&>tr]:border-(--color-border-default)">
              {COSTS.map((k) => (
                <tr key={k.key}>
                  <th scope="row" className="py-2 text-left font-normal text-(--color-text-secondary)">{k.label}</th>
                  {cols.map((c) => <td key={c.app} className={cell}>{pct(share(c.s[k.key], c.s))}</td>)}
                </tr>
              ))}
              <tr className="font-medium">
                <th scope="row" className="py-2 text-left font-medium">Payout %</th>
                {cols.map((c) => <td key={c.app} className={cn(cell, underLimit(payoutShare(c.s)) && red)}>{pct(payoutShare(c.s))}</td>)}
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      {byChannel.length > 0 && (
        <section>
          <h3 className="mb-1.5 text-body-sm text-(--color-text-secondary)">Sales in every channel, from Toast</h3>
          <table className="w-full text-body-md text-(--color-text-primary)">
            <thead>
              <tr className="text-body-sm text-(--color-text-secondary)">
                <td />
                {["Orders", "Sales", "Share"].map((c) => <th key={c} scope="col" className={cn(cell, "font-normal")}>{c}</th>)}
              </tr>
            </thead>
            <tbody className="[&>tr]:border-t [&>tr]:border-(--color-border-default)">
              {[...byChannel, { name: "All channels", orders: byChannel.reduce((n, c) => n + c.orders, 0), sales: allChannels }].map((c, i) => (
                <tr key={c.name} className={i === byChannel.length ? "font-medium" : undefined}>
                  <th scope="row" className={cn("py-2 text-left", i === byChannel.length ? "font-medium" : "font-normal text-(--color-text-secondary)")}>{c.name}</th>
                  <td className={cell}>{count(c.orders)}</td>
                  <td className={cell}>{usd(c.sales)}</td>
                  <td className={cell}>{pct(allChannels > 0 ? c.sales / allChannels : null)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className={cn(quiet, "mt-2")}>After most offers, so these are lower than the delivery sales above.</p>
        </section>
      )}
      <section>
        <h3 className="mb-1.5 text-body-sm text-(--color-text-secondary)">Paid each week, and the payout %</h3>
        <ol>
          {byWeek.map((w) => (
            <li key={w.from} className="grid grid-cols-[56px_1fr_64px_52px] items-center gap-3 py-1.5 text-body-md tabular-nums">
              <span className={quiet}>{dayRange(w.from, w.from)}</span>
              <span aria-hidden className="h-2 rounded-small bg-(--color-border-darker)" style={{ width: `${Math.max(1, (Math.max(0, w.s.paid) / most) * 100)}%` }} />
              <span className="text-right">{usd(w.s.paid)}</span>
              <span className={cn("text-right", underLimit(payoutShare(w.s)) && red)}>{pct(payoutShare(w.s))}</span>
            </li>
          ))}
        </ol>
      </section>
    </DetailDrawer>
  );
}
