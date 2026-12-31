"use client";
// What opens in the side panel of Payout reconciliation: one store (its payout, where it loses most, each app, and what sits behind them), or the orders checked against the POS.
import { DetailDrawer } from "@/components/ui/DetailDrawer";
import { AppLogo } from "@/components/moncafe/board/blocks";
import { costsMost } from "@/lib/moncafe/storeFindings";
import { addUp, dayRange, PAYOUT_APPS, payoutShare, share, underLimit, type Checks, type MoneyKey, type PayoutLine, type PayoutSums } from "@/lib/moncafe/storePayouts";
import type { Row } from "./StorePayoutsDashboard";
import { count, PanelGroup, PanelRow, PanelTop, pct, quiet, Small, upDown, usd, usd2 } from "./storePayoutParts";

export const COSTS: { key: MoneyKey; label: string }[] = [
  { key: "commission", label: "Commission" },
  { key: "promos", label: "Offers" },
  { key: "ads", label: "Ads" },
  { key: "refunds", label: "Refunds and errors" },
  { key: "other", label: "Other fees" },
];
export const costRows = (s: PayoutSums) => COSTS.filter((k) => Math.round(s[k.key] / 100) !== 0).map((k) => ({ label: k.label, sub: s[k.key] < 0 ? pct(share(-s[k.key], s)) : undefined, value: usd(s[k.key]) }));
export const AppLabel = ({ app }: { app: string }) => <span className="flex items-center gap-2"><AppLogo app={app} />{app}</span>;

export function StorePanel({ row, every, period, weeks, checks, ...nav }: { row: Row; /** Every store's lines in the period, to compare with. */ every: PayoutLine[]; period: { from: string; to: string }; weeks: { from: string; to: string }[]; checks?: Checks; onClose: () => void; onPrev?: () => void; onNext?: () => void }) {
  const s = row.now;
  const most = costsMost(row.nowLines, every);
  const apps = PAYOUT_APPS.map((app) => ({ app, s: addUp(row.nowLines.filter((l) => l.app === app)) })).filter((x) => x.s.sales > 0);
  const byWeek = weeks.map((w) => ({ ...w, s: addUp(row.lines.filter((l) => l.date >= w.from && l.date <= w.to)) })).reverse();
  const days = checks?.channels?.store === row.store ? checks.channels.days.filter((d) => d.date >= period.from && d.date <= period.to) : [];
  const channels = [...Map.groupBy(days, (d) => d.channel)].map(([name, ds]) => ({ name, orders: ds.reduce((n, d) => n + d.orders, 0), sales: ds.reduce((n, d) => n + d.sales, 0) })).sort((a, b) => b.sales - a.sales);
  const inPos = checks?.inPos?.store === row.store ? checks.inPos : undefined;
  return (
    <DetailDrawer open simple {...nav} title={row.store} meta={`${dayRange(period.from, period.to)}${row.franchise ? " · Franchise" : ""}`}>
      <PanelTop label="Paid to you" big={pct(payoutShare(s))} bad={underLimit(payoutShare(s))} sub={`${usd(s.paid)} of ${usd(s.sales)}`} finding={most ? `${most.app} ${most.label} cost more here than at your other stores` : undefined} />
      <PanelGroup title="By app">
        {apps.map((a) => (
          <PanelRow key={a.app} label={<AppLabel app={a.app} />} value={pct(payoutShare(a.s))} bad={underLimit(payoutShare(a.s))}>
            <Small rows={[{ label: "App sales", sub: `${count(a.s.orders)} orders`, value: usd(a.s.sales) }, ...costRows(a.s), { label: "Paid to you", value: usd(a.s.paid) }, { label: "Payout per order", value: a.s.orders > 0 ? usd2(a.s.paid / a.s.orders) : "–" }]} />
          </PanelRow>
        ))}
      </PanelGroup>
      <PanelGroup title="This store">
        <PanelRow label="What the apps took" value={usd(s.paid - s.sales)}><Small rows={costRows(s)} /></PanelRow>
        <PanelRow label="Sales against usual" value={upDown(row.usual)} bad={farDown(row.usual)}>
          <p className={quiet}>{row.usual === null ? "There aren’t enough weeks before this to compare with." : "Compared with the same weekdays in the 4 weeks before, without holidays."}</p>
        </PanelRow>
        <PanelRow label="Paid each week" value={`${byWeek.length} weeks`}>
          <Small rows={byWeek.map((w) => ({ label: dayRange(w.from, w.to), sub: usd(w.s.paid), value: pct(payoutShare(w.s)), bad: underLimit(payoutShare(w.s)) }))} />
        </PanelRow>
        {channels.length > 0 && (
          <PanelRow label="Every channel, from the POS" value={usd(channels.reduce((n, c) => n + c.sales, 0))}>
            <Small rows={channels.map((c) => ({ label: c.name, sub: `${count(c.orders)} orders`, value: usd(c.sales) }))} />
            <p className={`${quiet} mt-2`}>After most offers, so these are lower than the app sales.</p>
          </PanelRow>
        )}
        {inPos && !!inPos.missing?.length && <PanelRow label="Orders to check" sub="From all your reports" value={count(inPos.missing.length)}><Orders inPos={inPos} /></PanelRow>}
      </PanelGroup>
    </DetailDrawer>
  );
}
/** 20% down is worth a look; less than that is a normal week. */
export const farDown = (n: number | null) => n !== null && Math.round(n * 100) <= -20;

const Orders = ({ inPos }: { inPos: NonNullable<Checks["inPos"]> }) => <Small rows={(inPos.missing ?? []).map((o) => ({ label: `${dayRange(o.date, o.date)}, ${o.app}`, value: usd2(o.amount) }))} />;

export function OrdersPanel({ inPos, payouts, others, onClose, from, to }: { inPos: NonNullable<Checks["inPos"]>; payouts?: Checks["payouts"]; /** Stores with no POS orders of their own yet. */ others: number; from: string; to: string; onClose: () => void }) {
  const missing = inPos.missing ?? [];
  return (
    <DetailDrawer open simple onClose={onClose} title="Checked against POS" meta={`${inPos.store}, ${dayRange(from, to)}`}>
      <PanelTop label="In the POS, not in the payouts" big={usd(missing.reduce((n, x) => n + x.amount, 0))} sub={`${missing.length} ${missing.length === 1 ? "order" : "orders"}`} finding={missing.length ? "Check if these were cancelled before you ask the app" : "Every order is in the payouts"} />
      {missing.length > 0 && (
        <PanelGroup title="Orders">
          {missing.map((o, i) => <PanelRow key={i} label={<AppLabel app={o.app} />} sub={dayRange(o.date, o.date)} value={usd2(o.amount)} />)}
        </PanelGroup>
      )}
      <PanelGroup title="Also checked">
        <PanelRow label="Paid orders found in the POS" value={`${count(inPos.found)} of ${count(inPos.orders)}`} />
        {payouts && <PanelRow label="DoorDash payouts that add up" value={`${count(payouts.matched)} of ${count(payouts.count)}`} />}
        {others > 0 && <PanelRow label="Stores still waiting for POS reports" value={count(others)} />}
      </PanelGroup>
    </DetailDrawer>
  );
}
