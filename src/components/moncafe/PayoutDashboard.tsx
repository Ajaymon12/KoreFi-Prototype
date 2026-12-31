"use client";
// Mon' Cafe's Payout check dashboard: the Payout reconciliation agent's latest run (server/payouts → payoutCheck,
// stored by Update Dashboard). Laid out like the Stock & orders dashboard: cards in a grey tray, the week's money by
// app (sales down to what each app paid), the things to look at, by outlet, and the orders behind them in the data grid
// (components/ui/DataGrid: sort, filter, select, copy, Excel). Report only: nothing here changes anything.
import { ExternalLink, Sparkles } from "lucide-react";
import { CardTray, bad, grid, gridTable, headRowOf, nameCellOf, reportCard, rowCls, strongRow, useScrolled } from "@/components/finance/reportParts";
import { PinButton, ScheduleControl } from "@/components/mvp3/AgentDashboard";
import { Note } from "@/components/mvp3/pageParts";
import { DataGrid, type GridColumn } from "@/components/ui/DataGrid";
import { DetailDrawer, DetailList, DrawerSection } from "@/components/ui/DetailDrawer";
import { AppName } from "@/components/ui/ReportTable";
import { mc, useMc } from "@/lib/moncafe/client";
import { PageHeader } from "@/components/shell/PageHeader";
import type { OrderRow, payoutCheck } from "@/lib/moncafe/server/payouts";
import type { Dashboard } from "@/lib/mvp3/dashboards";
import { cn } from "@/lib/utils";

type Props = { d: Dashboard; actions?: React.ReactNode };
type Check = ReturnType<typeof payoutCheck>;
type Money = Check["byApp"][number];

const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const minus = (n: number) => (Math.round(n) ? `−${usd(n)}` : "–");
const { title, sub, big } = reportCard;
const card = cn(reportCard.card, "@2xl/cards:flex-1 @2xl/cards:basis-0 @max-4xl/cards:p-4");

const KIND: Record<string, string> = { unpaid: "Not paid", ghost: "App cancelled, kitchen made it", closed: "Store closed", offline: "Tablet offline", amount: "Amounts differ", missing: "Not in your POS", pos_only: "Not on the app's report" };
const COLUMNS: { label: string; of: (m: Money) => string; strong?: boolean }[] = [
  { label: "Orders", of: (m) => m.orders.toLocaleString("en-US") },
  { label: "Sales", of: (m) => usd(m.sales) },
  { label: "Commission", of: (m) => minus(m.commission) },
  { label: "Promotions", of: (m) => minus(m.promotions) },
  { label: "Ads", of: (m) => minus(m.ads) },
  { label: "Error charges", of: (m) => minus(m.errorCharges) },
  { label: "Paid to you", of: (m) => usd(m.paid), strong: true },
  { label: "Kept", of: (m) => `${m.keptPct}¢` },
];

function Page({ d, actions, children }: Props & { children: React.ReactNode }) {
  return (
    <>
      <PageHeader
        title={d.title}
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

export function PayoutDashboard({ d, actions }: Props) {
  const r = d.live?.data as Check | undefined;
  const { scrolled, onScroll } = useScrolled();
  if (!r?.byApp)
    return (
      <Page d={d} actions={actions}>
        <div className="p-4">
          <Note title="The Payout reconciliation agent hasn't run yet" text="It checks last week's delivery orders against your POS every Thursday at 8 AM. Open the agent and click Run now to check them now." />
        </div>
      </Page>
    );
  const t = r.totals;
  const cell = cn(grid, "h-11 px-3 text-left align-middle tabular-nums");
  const figure = cn(cell, "text-right");
  const nameCell = cn(nameCellOf(scrolled), "whitespace-nowrap");
  return (
    <Page d={d} actions={actions}>
      <div onScroll={onScroll} className="min-h-0 flex-1 overflow-auto contain-paint">
        <div className="sticky left-0 z-[4] flex flex-wrap items-center gap-2 px-4 pt-3">
          <span className="text-body-sm text-(--color-text-secondary)">Week of {r.label}</span>
        </div>
        <div className="sticky left-0 px-4 py-3">
          <CardTray label="The week's payouts, the orders and what stands out" className="@2xl/cards:flex-row">
            <div className={card}>
              <p className={title}>The apps paid you</p>
              <p className={big}>{usd(t.paid)}</p>
              <p className={sub}>{`of ${usd(t.sales)} in sales · you kept ${t.keptPct}¢ of every dollar`}</p>
            </div>
            <div className={card}>
              <p className={title}>Orders matched with your POS</p>
              <p className={big}>{`${r.orders.checkOut.toLocaleString("en-US")} of ${r.orders.checked.toLocaleString("en-US")}`}</p>
              <p className={sub}>{r.orders.toCheck ? `check out · ${r.orders.toCheck} ${r.orders.toCheck === 1 ? "order needs" : "orders need"} a look` : "check out · nothing to look at"}</p>
            </div>
            <div className={card}>
              <p className={cn(title, "flex items-center gap-1.5")}>
                <Sparkles aria-hidden className="size-4 text-(--color-primary)" />
                What stands out
              </p>
              <ul className="space-y-1 text-body-sm text-(--color-text-primary)">
                {r.problems.length ? r.problems.slice(0, 3).map((p) => <li key={`${p.kind}${p.outlet}${p.title}`}>⚠️ {p.outlet}: {p.title}</li>) : <li>Every order checks out.</li>}
                {r.orders.cancelledButPaid > 0 && <li className="text-(--color-text-secondary)">{r.orders.cancelledButPaid} orders cancelled after the kitchen made them were still paid: nothing to do.</li>}
              </ul>
            </div>
          </CardTray>
        </div>

        <section className="space-y-2 pb-6">
          <div className="flex flex-wrap items-baseline gap-x-2 px-4">
            <h2 className="text-heading-sm text-(--color-text-primary)">Where the money went</h2>
            <span className="text-body-sm text-(--color-text-secondary)">From each app&apos;s payout report</span>
          </div>
          <div className="px-4">
            <table className={gridTable}>
              <thead>
                <tr className={headRowOf(false)}>
                  <th className={nameCell}>App</th>
                  {COLUMNS.map((c) => (
                    <th key={c.label} className={figure}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {r.byApp.map((m) => (
                  <tr key={m.app} className={rowCls}>
                    <th scope="row" className={nameCell}>
                      {m.app}
                    </th>
                    {COLUMNS.map((c) => (
                      <td key={c.label} className={cn(figure, c.strong && "font-medium")}>
                        {c.of(m)}
                      </td>
                    ))}
                  </tr>
                ))}
                <tr className={cn(rowCls, strongRow)}>
                  <th scope="row" className={cn(nameCell, "font-medium")}>
                    All apps
                  </th>
                  {COLUMNS.map((c) => (
                    <td key={c.label} className={cn(figure, "font-medium")}>
                      {c.of({ app: "DoorDash", ...t })}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
            <p className="mt-2 text-body-sm text-(--color-text-secondary)">{r.note}</p>
          </div>
        </section>

        <section className="space-y-2 pb-6">
          <div className="flex flex-wrap items-baseline gap-x-2 px-4">
            <h2 className="text-heading-sm text-(--color-text-primary)">What to look at</h2>
            <span className="text-body-sm text-(--color-text-secondary)">
              {r.problems.length} {r.problems.length === 1 ? "thing" : "things"} · {r.orders.toCheck} {r.orders.toCheck === 1 ? "order" : "orders"}
            </span>
          </div>
          <div className="px-4">
            {r.problems.length ? (
              <table className={gridTable}>
                <thead>
                  <tr className={headRowOf(false)}>
                    <th className={nameCell}>Outlet</th>
                    <th className={cell}>What happened</th>
                    <th className={figure}>Orders</th>
                    <th className={cell}>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {r.problems.map((p) => (
                    <tr key={`${p.kind}${p.outlet}${p.title}${p.orderIds[0]}`} className={rowCls}>
                      <th scope="row" className={nameCell}>
                        {p.outlet}
                      </th>
                      <td className={cn(cell, bad, "whitespace-nowrap")}>{KIND[p.kind] ?? p.title}</td>
                      <td className={figure}>{p.orders}</td>
                      <td className={cn(cell, "py-2 whitespace-normal text-(--color-text-secondary)")}>{p.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-body-md text-(--color-text-secondary)">Every order checks out.</p>
            )}
          </div>
        </section>

        {r.orders.toCheck > 0 && <OrdersToCheck week={r.week} label={r.label} />}
      </div>
    </Page>
  );
}

// ───────── The orders, one by one ─────────

const PORTAL: Record<OrderRow["app"], string> = { DoorDash: "https://merchant-portal.doordash.com", "Uber Eats": "https://merchants.ubereats.com", Grubhub: "https://restaurant.grubhub.com" };
const ORDER_COLUMNS: GridColumn<OrderRow>[] = [
  { key: "id", header: "Order ID", type: "id", width: 132, value: (o) => o.id, href: (o) => PORTAL[o.app] },
  { key: "app", header: "App", type: "app", width: 116, value: (o) => o.app, filter: true },
  { key: "outlet", header: "Outlet", type: "text", width: 142, value: (o) => o.outlet, filter: true },
  { key: "date", header: "Date", type: "date", width: 88, value: (o) => o.date },
  { key: "what", header: "What happened", type: "tag", width: 226, value: (o) => KIND[o.kind] ?? o.title, filter: true },
  { key: "value", header: "Order value", type: "money", width: 118, value: (o) => o.value },
  { key: "pos", header: "POS sales", type: "money", width: 108, value: (o) => o.posSales },
  { key: "paid", header: "App paid", type: "money", width: 104, value: (o) => o.paid },
];
const orderKey = (o: OrderRow) => `${o.app}|${o.id}`;
const NONE: OrderRow[] = [];
const exact = (n: number | null) => (n === null ? "–" : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

function OrdersToCheck({ week, label }: { week: string; label: string }) {
  const { data, error, loading } = useMc(() => mc.payoutOrders(week), week, `payouts:${week}`);
  const end = new Date(Date.parse(`${week}T00:00:00Z`) + 6 * 864e5).toISOString().slice(0, 10);
  return (
    <section aria-labelledby="orders-h" className="sticky left-0 space-y-2 px-4 pb-6">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h2 id="orders-h" className="text-heading-sm text-(--color-text-primary)">
          Orders to check
        </h2>
        <span className="text-body-sm text-(--color-text-secondary)">Every order behind the list above</span>
      </div>
      <DataGrid
        label="Orders to check"
        noun={["order", "orders"]}
        columns={ORDER_COLUMNS}
        rows={data ?? NONE}
        rowKey={orderKey}
        fileName={`mon-cafe-payout-check-orders-${week}-to-${end}`}
        loading={loading}
        error={error && `Couldn't load the orders. ${error.message}`}
        empty={`Every order from ${label} checks out.`}
        detail={(o, nav) => <OrderDetail o={o} {...nav} />}
      />
    </section>
  );
}

function OrderDetail({ o, ...nav }: { o: OrderRow; onClose: () => void; onPrev?: () => void; onNext?: () => void }) {
  return (
    <DetailDrawer
      open
      {...nav}
      eyebrow="Order to check"
      title={o.id}
      meta={`${o.outlet} · ${new Date(`${o.date}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })}, ${o.time}`}
      footer={
        <a href={PORTAL[o.app]} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-body-sm text-(--color-text-clickable) underline-offset-2 hover:underline">
          Open {o.app} <ExternalLink aria-hidden className="size-3.5" />
        </a>
      }
    >
      <DrawerSection title="What happened">
        <div className="px-4">
          <p className="text-body-md font-medium text-(--color-text-primary)">{o.title}</p>
          <p className="mt-1 text-body-md text-(--color-text-secondary)">{o.detail}</p>
        </div>
      </DrawerSection>
      <DetailList
        rows={[
          { label: "App", value: <AppName source={o.app.toLowerCase().replace(" ", "")} name={o.app} /> },
          { label: "Order value", value: exact(o.value) },
          { label: "POS sales", value: exact(o.posSales) },
          { label: "App paid", value: exact(o.paid) },
        ]}
      />
    </DetailDrawer>
  );
}
