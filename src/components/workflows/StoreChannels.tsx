"use client";
// One store's sales in every channel, from its Toast orders.
import { Section } from "@/components/moncafe/board/blocks";
import { Note } from "@/components/mvp3/pageParts";
import { AppName } from "@/components/ui/ReportTable";
import { dayRange, type Checks, type PayoutApp, type Period } from "@/lib/moncafe/storePayouts";
import { count, pct, PlainTable, quiet, SOURCE, usd } from "./storePayoutParts";

export function StoreChannels({ channels, period }: { channels: NonNullable<Checks["channels"]>; period: Period }) {
  const days = channels.days.filter((d) => d.date >= period.from && d.date <= period.to);
  const rows = [...Map.groupBy(days, (d) => d.channel)].map(([channel, ds]) => ({ channel, orders: ds.reduce((n, d) => n + d.orders, 0), sales: ds.reduce((n, d) => n + d.sales, 0) })).sort((a, b) => b.sales - a.sales);
  const total = { orders: rows.reduce((n, r) => n + r.orders, 0), sales: rows.reduce((n, r) => n + r.sales, 0) };
  const cells = (r: { orders: number; sales: number }) => [pct(total.sales > 0 ? r.sales / total.sales : null), usd(r.sales), count(r.orders), r.orders ? `$${(r.sales / r.orders / 100).toFixed(2)}` : "–"];
  return (
    <Section title={`${channels.store}, sales by channel, ${dayRange(period.from, period.to)}`}>
      {rows.length ? (
        <PlainTable
          label="Sales by channel"
          first="Channel"
          cols={["Share of sales", "Sales", "Orders", "Average order"]}
          rows={[...rows.map((r) => ({ key: r.channel, name: r.channel in SOURCE ? <AppName source={SOURCE[r.channel as PayoutApp]} name={r.channel} /> : r.channel, cells: cells(r) })), { key: "all", name: "All channels", strong: true, cells: cells(total) }]}
        />
      ) : (
        <Note title="No Toast orders here" text="There are none in this period." />
      )}
      <p className={quiet}>From Toast, after most offers. The other tabs show delivery sales before offers, so the two don&apos;t compare. Only {channels.store} is here, because it&apos;s the only store whose Toast orders KoreFi has.</p>
    </Section>
  );
}
