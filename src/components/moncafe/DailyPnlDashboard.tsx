"use client";
// Mon' Cafe's Daily P&L dashboard: the figures of the Daily P&L flow's latest run (korefi → Build P&L, stored by
// Update Dashboard), not a mock. Totals on top, then each channel, store and item against the same day last week.
import Link from "next/link";
import { cn } from "@/lib/utils";
import type { Dashboard } from "@/lib/mvp3/dashboards";
import type { buildPnl } from "@/lib/moncafe/server/pnl";
import { Note, Section, StatTiles, card } from "@/components/mvp3/pageParts";
import { AgentNote, DashboardFrame } from "@/components/mvp3/dashboardParts";

type Pnl = ReturnType<typeof buildPnl>;
type Row = Pnl["byChannel"][number];

const usd = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;

function Change({ c }: { c: number | null }) {
  if (c == null) return <span className="text-(--color-text-tertiary)">–</span>;
  const r = Math.round(c);
  return <span className={cn("tabular-nums", r > 0 ? "text-(--color-text-success)" : r < 0 ? "text-(--color-text-danger)" : "text-(--color-text-secondary)")}>{r > 0 ? `▲ ${r}%` : r < 0 ? `▼ ${-r}%` : "flat"}</span>;
}

function Table({ rows, label, fees }: { rows: Row[]; label: string; fees: boolean }) {
  const th = "px-3 py-2 text-right font-normal whitespace-nowrap";
  const td = "px-3 py-2.5 text-right tabular-nums whitespace-nowrap";
  return (
    <div className={cn(card, "overflow-x-auto")}>
      <table className="w-full text-body-md">
        <thead className="border-b border-(--color-border-default) text-body-sm text-(--color-text-secondary)">
          <tr>
            <th className="px-3 py-2 text-left font-normal">{label}</th>
            <th className={th}>Sales</th>
            {fees && (
              <>
                <th className={th}>Promos</th>
                <th className={th}>Card fees</th>
                <th className={th}>Commission</th>
                <th className={th}>Chargebacks</th>
              </>
            )}
            <th className={th}>Net after fees</th>
            <th className={th}>≈ Food</th>
            <th className={th}>Kept</th>
            <th className={th}>Kept %</th>
            <th className={th}>vs last week</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-(--color-border-default)">
          {rows.map((r) => (
            <tr key={r.name}>
              <td className="px-3 py-2.5 whitespace-nowrap text-(--color-text-primary)">{r.name}</td>
              <td className={td}>{usd(r.sales)}</td>
              {fees && (
                <>
                  <td className={cn(td, "text-(--color-text-secondary)")}>{r.promos ? usd(-r.promos) : "–"}</td>
                  <td className={cn(td, "text-(--color-text-secondary)")}>{r.cardFees ? usd(-r.cardFees) : "–"}</td>
                  <td className={cn(td, "text-(--color-text-secondary)")}>{r.commission ? usd(-r.commission) : "–"}</td>
                  <td className={cn(td, "text-(--color-text-secondary)")}>{r.chargebacks ? usd(-r.chargebacks) : "–"}</td>
                </>
              )}
              <td className={td}>{usd(r.net)}</td>
              <td className={cn(td, "text-(--color-text-secondary)")}>{usd(-r.food)}</td>
              <td className={cn(td, "font-medium text-(--color-text-primary)")}>{usd(r.kept)}</td>
              <td className={td}>{r.keptPct}%</td>
              <td className={td}>
                <Change c={r.change} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Items({ title, rows, by }: { title: string; rows: Row[]; by: "kept" | "pct" }) {
  return (
    <div className={cn(card, "p-4")}>
      <p className="text-body-sm text-(--color-text-secondary)">{title}</p>
      <ol className="mt-2 space-y-1.5 text-body-md">
        {rows.map((r) => (
          <li key={r.name} className="flex items-baseline justify-between gap-3">
            <span className="truncate text-(--color-text-primary)">{r.name}</span>
            <span className="shrink-0 tabular-nums text-(--color-text-secondary)">{by === "kept" ? `${usd(r.kept)} kept of ${usd(r.sales)}` : `keeps ${r.keptPct}% of ${usd(r.sales)}`}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function DailyPnlDashboard({ d }: { d: Dashboard }) {
  const p = d.live?.data as Pnl | undefined;
  const t = p?.totals;
  const lw = p?.lastWeek;
  return (
    <DashboardFrame d={d} subtitle={p ? `Mon' Cafe · ${p.dayLabel}, compared with ${p.compareLabel} · all 4 stores` : "Mon' Cafe · all 4 stores"}>
      {!p || !t ? (
        <Note title="The Daily P&L agent hasn't run yet" text="It runs every day at 8 AM. Open the agent and click Test Flow to build today's P&L now." />
      ) : (
        <>
          {p.latest && <p className="rounded-large bg-(--color-neutral-lightest) px-4 py-3 text-body-md text-(--color-text-secondary)">Yesterday isn&apos;t in the Google Sheets yet, so this is the latest day they have: {p.dayLabel}.</p>}

          <AgentNote d={d} agent="Daily operational P&L" />

          <StatTiles
            caption={`${p.dayLabel} · ${t.deliveryOrders.toLocaleString("en-US")} delivery orders`}
            stats={[
              { label: "Sales", value: usd(t.sales), sub: lw ? `${usd(lw.sales)} on ${p.compareLabel}` : "All channels" },
              { label: "Net after fees", value: usd(t.net), sub: `${usd(t.promos + t.cardFees + t.commission + t.chargebacks)} in promos, fees and chargebacks` },
              { label: "Kept after food", value: usd(t.kept), sub: `≈ ${usd(t.food)} food at ${p.settings.foodPct}% of sales` },
              { label: "Profit after staff", value: usd(t.profit), tone: t.profit < 0 ? "danger" : undefined, sub: <>{t.margin}% of sales · <Change c={lw?.profit ? ((t.profit - lw.profit) / Math.abs(lw.profit)) * 100 : null} /> vs {p.compareLabel}</> },
            ]}
          />

          <Section id="pnl-channels" title="By channel">
            <Table rows={p.byChannel} label="Channel" fees />
          </Section>

          <Section id="pnl-stores" title="By store, ranked by what it kept">
            <Table rows={p.byOutlet} label="Store" fees={false} />
          </Section>

          <Section id="pnl-items" title="Items">
            <div className="grid gap-3 sm:grid-cols-2">
              <Items title="Kept the most" rows={p.topItems} by="kept" />
              <Items title="Keeps the least per sale" rows={p.bottomItems} by="pct" />
            </div>
          </Section>

          <p className="text-body-sm text-(--color-text-secondary)">
            ≈ Food ({p.settings.foodPct}% of sales) and staff ({p.settings.staffText}) are estimates from your cost settings, not invoices or payroll. Change them on the P&amp;L page or by messaging the bot, e.g. “food 32%”. Staff comes off the total only. Read from your Toast and delivery-app Google Sheets.{" "}
            {d.live && (
              <Link href={d.live.href} className="text-(--color-text-clickable) hover:underline">
                Edit the agent
              </Link>
            )}
          </p>
        </>
      )}
    </DashboardFrame>
  );
}
