"use client";
// The parts a dashboard is made of (lib/moncafe/boards → BLOCKS), drawn as the Master components file has them: the money
// figure, a group of figures, and tables. Each takes the same payout figures (server/payouts → payoutWeeks), so any mix
// of them agrees. A figure whose report isn't uploaded shows as "–", never as zero. Report only.
import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { CardTray, dataTable, grid, headRowOf, nameCellOf, reportCard, rowCls, strongRow } from "@/components/finance/reportParts";
import { DataGrid, type GridColumn } from "@/components/ui/DataGrid";
import { DetailDrawer, DetailList, DrawerSection } from "@/components/ui/DetailDrawer";
import { AppName } from "@/components/ui/ReportTable";
import { asset } from "@/lib/asset";
import type { TemplateId } from "@/lib/moncafe/boards";
import { DAY, isoDay } from "@/lib/moncafe/time";
import type { OrderRow, PayoutWeeks } from "@/lib/moncafe/server/payouts";
import { cn } from "@/lib/utils";

type AppRow = PayoutWeeks["byApp"][number];

const LIMIT = 30; // The most the apps should keep, in %.
const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const num = (n: number) => n.toLocaleString("en-US");
const orders = (n: number) => `${num(n)} ${n === 1 ? "order" : "orders"}`;
const signed = (n: number) => `${Math.round(n) < 0 ? "−" : "+"}${usd(Math.abs(n))}`;
const list = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
const day = (iso: string, weekday = false) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { ...(weekday && { weekday: "short" }), month: "short", day: "numeric", timeZone: "UTC" });
const slug = (app: string) => app.toLowerCase().replace(" ", "");
const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((n, x) => n + f(x), 0);
const quiet = "text-(--color-text-secondary)";
const link = "rounded-small text-body-md text-(--color-text-clickable) outline-none hover:underline focus-visible:outline-2 focus-visible:outline-(--color-focus-primary)";

const KIND: Record<string, string> = { unpaid: "Not paid", ghost: "App cancelled, kitchen made it", closed: "Store closed", offline: "Tablet offline", amount: "Amounts differ", missing: "Not in your POS", pos_only: "Not on the app's report" };

export function AppLogo({ app }: { app: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={asset(`/dashboard/${slug(app)}.png`)} alt="" width={16} height={16} className="size-4 shrink-0 rounded-[2px] object-cover" />;
}

const AppLabel = ({ app }: { app: string }) => (
  <span className="flex items-center gap-2">
    <AppLogo app={app} />
    {app}
  </span>
);

/** What's missing, in words, or null when every report is in. */
export function noticeOf(r: PayoutWeeks): { title: string; text: string } | null {
  const short = r.uploads.filter((u) => u.missing.length);
  if (!short.length) return null;
  const pos = short.filter((u) => u.source === "POS");
  const apps = short.filter((u) => u.source !== "POS");
  if (r.weeks > 1) return { title: "Some reports aren't uploaded yet", text: `${list([...new Set(short.map((u) => `${u.source} (${u.label})`))])}. The figures cover what is uploaded.` };
  const shown = r.byApp.length;
  const none = apps.filter((u) => !u.days.length).map((u) => u.source);
  if (r.going) {
    const some = r.uploads.filter((u) => u.source !== "POS" && u.days.length);
    return { title: "This week isn't finished", text: some.length ? `${list(some.map((u) => `${u.source} is uploaded up to ${day(u.days.at(-1)!, true)}`))}.${none.length ? ` ${list(none)} ${none.length === 1 ? "isn't" : "aren't"} uploaded yet.` : ""}` : "None of its app reports are uploaded yet." };
  }
  if (none.length === shown) return { title: `No app reports for ${r.label} are uploaded yet`, text: "Orders are checked as each report is uploaded." };
  if (none.length) {
    const rest = r.byApp.filter((a) => a.money).map((a) => a.app);
    return { title: `${list(none.map((n) => (n.endsWith("s") ? `${n}'` : `${n}'s`)))} ${none.length === 1 ? "report" : "reports"} for ${r.label} ${none.length === 1 ? "isn't" : "aren't"} uploaded yet`, text: `Totals cover ${list(rest)} only.` };
  }
  if (apps.length) return { title: `${apps[0].source} is missing ${list(apps[0].missing.map((d) => day(d, true)))}`, text: `Totals cover ${apps[0].days.length} of 7 ${apps[0].source} days. The other orders are waiting to be checked.` };
  return pos[0].days.length ? { title: `POS data is missing ${list(pos[0].missing.map((d) => day(d, true)))}`, text: "Orders from those days aren't checked yet." } : { title: `POS data for ${r.label} isn't in yet`, text: "Payouts and fees below come from the apps' reports. Orders can't be checked until the POS data is uploaded." };
}

// ───────── Figures ─────────

/** A figure week by week. The last point is the newest week. */
export function Trend({ points, label, title }: { points: number[]; label: string; title: string }) {
  if (points.length < 2) return null;
  const [lo, hi] = [Math.min(...points), Math.max(...points)];
  const at = points.map((p, i) => [(i / (points.length - 1)) * 100, 90 - ((p - lo) / (hi - lo || 1)) * 80] as const);
  const end = at[at.length - 1];
  return (
    <div role="img" aria-label={label} title={title} className="relative h-14 w-[218px] max-w-full">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden className="size-full overflow-visible">
        <polyline points={at.map((p) => p.join(",")).join(" ")} fill="none" stroke="var(--gray-1000)" strokeWidth="1.25" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      </svg>
      <span aria-hidden className="absolute size-2 -translate-1/2 rounded-circle bg-(--brand-900)" style={{ left: `${end[0]}%`, top: `${end[1]}%` }} />
    </div>
  );
}

/** The one number that leads the page. */
export function Paid({ r }: { r: PayoutWeeks }) {
  const t = r.totals;
  return (
    <section aria-label="What you were paid" className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
      <div>
        <p className={cn("text-body-lg", quiet)}>You were paid</p>
        <p className="text-[44px] leading-[52px] font-normal text-(--color-text-primary) tabular-nums">{t ? usd(t.paid) : "–"}</p>
        <p className={cn("flex flex-wrap gap-x-3 text-body-md", quiet)}>
          <span>of {t ? usd(t.sales) : "–"} in app sales</span>
          {r.change && (
            <span className={r.change.amount < 0 ? "text-(--red-1100)" : "text-(--green-1100)"}>
              {signed(r.change.amount)} vs {r.weeks === 1 ? "the week before" : `the ${r.weeks} weeks before`}
              {r.change.apps < r.byApp.length && `, ${r.change.apps} ${r.change.apps === 1 ? "app" : "apps"}`}
            </span>
          )}
        </p>
      </div>
      {r.trend.length > 1 && (
        <div className="space-y-1.5 pr-1.5">
          <Trend
            points={r.trend.map((p) => p.paid)}
            label={`Paid each week, from ${usd(r.trend[0].paid)} (${r.trend[0].week}) to ${usd(r.trend.at(-1)!.paid)} (${r.trend.at(-1)!.week})`}
            title={`${r.trend.length} weeks: ${usd(Math.min(...r.trend.map((p) => p.paid)))} to ${usd(Math.max(...r.trend.map((p) => p.paid)))}`}
          />
          <p className={cn("text-body-sm", quiet)}>{r.trend.length === 12 ? "Last 12 weeks" : `${r.trend.length} of the last 12 weeks`}</p>
        </div>
      )}
    </section>
  );
}

type Figure = { label: string; value: string; note: string; tone?: "check" | "bad" };
const nothing = (label: string): Figure => ({ label, value: "–", note: "Waiting for reports" });

/** What matters beside the money depends on what the dashboard is about. */
function figuresOf(r: PayoutWeeks, template: TemplateId): Figure[] {
  const t = r.totals;
  if (template === "by-store") {
    const [top, low] = [r.byStore[0], r.byStore.at(-1)];
    if (!t || !top || !low) return ["Paid the most", "Paid the least", "Biggest drop"].map(nothing);
    const down = r.byStore.filter((s) => s.change !== null && s.change < 0).sort((a, b) => a.change! - b.change!)[0];
    const known = r.byStore.some((s) => s.change !== null);
    return [
      { label: "Paid the most", value: top.outlet, note: usd(top.paid) },
      { label: "Paid the least", value: low.outlet, note: usd(low.paid) },
      down ? { label: "Biggest drop", value: down.outlet, note: `${signed(down.change!)} vs ${r.weeks === 1 ? "the week before" : "the weeks before"}` } : { label: "Biggest drop", value: known ? "None" : "–", note: known ? "No store was paid less" : "Needs every app's report" },
    ];
  }
  if (template === "by-app") {
    const has = r.byApp.flatMap((a) => (a.money ? [{ app: a.app, ...a.money }] : []));
    if (!has.length) return ["Paid the most", "Kept the most", "The apps kept"].map(nothing);
    const paid = has.reduce((a, b) => (b.paid > a.paid ? b : a));
    const kept = has.reduce((a, b) => (b.keptPct > a.keptPct ? b : a));
    return [
      { label: "Paid the most", value: paid.app, note: usd(paid.paid) },
      { label: "Kept the most", value: kept.app, note: `${kept.keptPct.toFixed(1)}% of its sales` },
      { label: "The apps kept", value: `${t!.keptPct.toFixed(1)}%`, note: `Your limit is ${LIMIT}%`, tone: t!.keptPct > LIMIT ? "bad" : undefined },
    ];
  }
  if (template === "by-week") {
    const ws = r.trend.slice(-r.weeks);
    if (!ws.length) return ["Best week", "Lowest week", "Average week"].map(nothing);
    const best = ws.reduce((a, b) => (b.paid > a.paid ? b : a));
    const low = ws.reduce((a, b) => (b.paid < a.paid ? b : a));
    return [
      { label: "Best week", value: usd(best.paid), note: best.week },
      { label: "Lowest week", value: usd(low.paid), note: low.week },
      { label: "Average week", value: usd(sum(ws, (w) => w.paid) / ws.length), note: `Over ${ws.length} ${ws.length === 1 ? "week" : "weeks"}` },
    ];
  }
  const [checked, toCheck] = [sum(r.byApp, (a) => a.checked), sum(r.byApp, (a) => a.toCheck)];
  return [
    t ? { label: "The apps kept", value: `${t.keptPct.toFixed(1)}%`, note: `${usd(t.sales - t.paid)}, your limit is ${LIMIT}%`, tone: t.keptPct > LIMIT ? "bad" : undefined } : nothing("The apps kept"),
    checked ? { label: "Orders matched", value: num(checked - toCheck), note: `of ${num(checked)} checked with your POS` } : nothing("Orders matched"),
    checked ? { label: "Orders to check", value: num(toCheck), note: `Worth ${exact(sum(r.byApp, (a) => a.toCheckValue))}`, tone: toCheck ? "check" : undefined } : nothing("Orders to check"),
  ];
}

export function Figures({ r, template }: { r: PayoutWeeks; template: TemplateId }) {
  return (
    <CardTray label="Key figures" className="@xl/cards:flex-row">
      {figuresOf(r, template).map((f) => (
        <div key={f.label} className={cn(reportCard.card, "gap-1 @xl/cards:flex-1 @xl/cards:basis-0 @max-4xl/cards:p-4")}>
          <p className={reportCard.title}>{f.label}</p>
          <p className={cn(reportCard.big, "break-words", f.tone === "check" && "text-(--color-text-clickable)", f.tone === "bad" && "text-(--color-text-danger)")}>{f.value}</p>
          <p className={reportCard.sub}>{f.note}</p>
        </div>
      ))}
    </CardTray>
  );
}

// ───────── Tables ─────────

export function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="space-y-2.5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-subtitle-lg font-normal text-(--color-text-primary)">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

type Column<T> = { label: string; of: (x: T) => React.ReactNode; left?: boolean; strong?: boolean };
/** The Master table: names on the left stay put while the figures scroll sideways. `total`: the last row, set apart. */
function Table<T>({ label, name, columns, rows, rowKey, nameOf, total }: { label: string; name: string; columns: Column<T>[]; rows: T[]; rowKey: (x: T) => string; nameOf: (x: T) => React.ReactNode; total?: { name: string; row: T } }) {
  const [x, setX] = useState(false);
  const scrolled = { x, y: false };
  const cell = (c: Column<T>) => cn(grid, "px-3 align-middle whitespace-nowrap tabular-nums", c.left ? "text-left" : "text-right");
  const head = cn(nameCellOf(scrolled), "whitespace-nowrap");
  const cells = (row: T, strong?: boolean) => columns.map((c) => <td key={c.label} className={cn(cell(c), (c.strong || strong) && "font-medium")}>{c.of(row)}</td>);
  return (
    <div className="overflow-x-auto" onScroll={(e) => setX(e.currentTarget.scrollLeft > 0)}>
      <table aria-label={label} className={dataTable}>
        <thead>
          <tr className={headRowOf(false)}>
            <th scope="col" className={cn(head, "text-(--color-text-secondary)")}>{name}</th>
            {columns.map((c) => <th scope="col" key={c.label} className={cn(cell(c), "font-normal")}>{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)} className={rowCls}>
              <th scope="row" className={head}>{nameOf(row)}</th>
              {cells(row)}
            </tr>
          ))}
          {total && (
            <tr className={cn(rowCls, strongRow)}>
              <th scope="row" className={cn(head, "font-medium")}>{total.name}</th>
              {cells(total.row, true)}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

const change = (n: number | null) => (n === null ? "–" : <span className={n < 0 ? "text-(--red-1100)" : "text-(--green-1100)"}>{signed(n)}</span>);
const kept = (pct: number) => <span className={cn(Math.round(pct) > LIMIT && "text-(--red-1100)")}>{Math.round(pct)}%</span>;
function Bar({ share }: { share: number }) {
  return (
    <span aria-hidden className="block h-1.5 w-28 rounded-circle bg-(--gray-300)">
      <span className="block h-full rounded-circle bg-(--brand-900)" style={{ width: `${Math.max(0, Math.min(1, share)) * 100}%` }} />
    </span>
  );
}

const minus = (n: number) => (Math.round(n) ? `−${usd(n)}` : "$0");
type Line = Pick<AppRow, "money" | "change">;
const COLUMNS: { label: string; of: (m: NonNullable<AppRow["money"]>, l: Line) => React.ReactNode; strong?: boolean }[] = [
  { label: "Orders", of: (m) => num(m.orders) },
  { label: "Sales", of: (m) => usd(m.sales) },
  { label: "Commission", of: (m) => <>{minus(m.commission)} <span className="text-(--color-text-secondary)">({m.sales ? Math.round((m.commission / m.sales) * 100) : 0}%)</span></> },
  { label: "Promos", of: (m) => minus(m.promotions) },
  { label: "Ads", of: (m) => minus(m.ads) },
  { label: "Chargebacks", of: (m) => minus(m.errorCharges) },
  { label: "Paid", of: (m) => usd(m.paid), strong: true },
  { label: "Change", of: (_, l) => (l.change === null ? "–" : <span className={l.change < 0 ? "text-(--red-1100)" : "text-(--green-1100)"}>{signed(l.change)}</span>) },
  { label: "Apps kept", of: (m) => <span className={cn(Math.round(m.keptPct) > LIMIT && "text-(--red-1100)")}>{Math.round(m.keptPct)}%</span> },
];


export function ByApp({ r }: { r: PayoutWeeks }) {
  const columns = COLUMNS.map((c): Column<Line> => ({ label: c.label, strong: c.strong, of: (l) => (l.money ? c.of(l.money, l) : "–") }));
  const all = { app: "All apps", money: r.totals, change: r.change && r.change.apps === r.byApp.length ? r.change.amount : null };
  return (
    <Section title="By app">
      <Table<Line & { app: string }> label="By app" name="App" columns={columns} rows={r.byApp} rowKey={(a) => a.app} nameOf={(a) => <AppLabel app={a.app} />} total={r.byApp.length > 1 ? { name: "All apps", row: all } : undefined} />
    </Section>
  );
}

export function ByStore({ r }: { r: PayoutWeeks }) {
  type Row = PayoutWeeks["byStore"][number];
  const most = Math.max(1, ...r.byStore.map((s) => s.paid));
  const has = (f: (s: Row) => React.ReactNode) => (s: Row) => (r.totals ? f(s) : "–");
  return (
    <Section title="By store">
      <Table<Row>
        label="By store"
        name="Store"
        rows={r.byStore}
        rowKey={(s) => s.outlet}
        nameOf={(s) => s.outlet}
        columns={[
          { label: "Compared", left: true, of: has((s) => <Bar share={s.paid / most} />) },
          { label: "Paid", strong: true, of: has((s) => usd(s.paid)) },
          { label: "Sales", of: has((s) => usd(s.sales)) },
          { label: "Apps kept", of: has((s) => kept(s.keptPct)) },
          { label: "Change", of: (s) => change(s.change) },
        ]}
      />
    </Section>
  );
}

export function ByWeek({ r }: { r: PayoutWeeks }) {
  type Row = PayoutWeeks["trend"][number];
  const rows = r.trend.slice(-r.weeks).reverse();
  const most = Math.max(1, ...rows.map((w) => w.paid));
  return (
    <Section title="By week">
      {rows.length ? (
        <Table<Row>
          label="By week"
          name="Week"
          rows={rows}
          rowKey={(w) => w.monday}
          nameOf={(w) => w.week}
          columns={[
            { label: "Compared", left: true, of: (w) => <Bar share={w.paid / most} /> },
            { label: "Paid", strong: true, of: (w) => usd(w.paid) },
            { label: "Sales", of: (w) => usd(w.sales) },
            { label: "Orders", of: (w) => num(w.orders) },
            { label: "Apps kept", of: (w) => kept(w.keptPct) },
          ]}
        />
      ) : (
        <p className={cn("text-body-md", quiet)}>No week here has every report yet.</p>
      )}
      {rows.length > 0 && rows.length < r.weeks && <p className={cn("text-body-sm", quiet)}>Weeks still missing a report are left out.</p>}
    </Section>
  );
}

/** When each report was uploaded: one line for a single week. */
export function Uploads({ r }: { r: PayoutWeeks }) {
  return (
    <div className="space-y-1 text-body-sm text-(--color-text-secondary)">
      {r.weeks === 1 && (
        <ul aria-label="Reports" className="flex flex-wrap gap-x-4 gap-y-1">
          {r.uploads.map((u) => (
            <li key={u.source}>
              <span className="text-(--color-text-primary)">{u.source}</span> {u.uploaded ? `Uploaded ${day(u.uploaded, true)}` : "Not uploaded"}
            </li>
          ))}
        </ul>
      )}
      <p className="text-body-sm text-(--color-text-secondary)">Sample data. The apps&apos; payout reports are compared with the POS, not with your bank.</p>
    </div>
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
const orderKey = (o: OrderRow) => `${o.app}|${o.id}|${o.date}`;
const exact = (n: number | null) => (n === null ? "–" : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

const FIRST = 3;

/** The first few, then all of them in the data grid (sort, select, copy, Excel). */
export function OrdersToCheck({ r }: { r: PayoutWeeks }) {
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const checked = r.byApp.some((a) => a.checked);
  const waiting = sum(r.byApp, (a) => a.waiting);
  const end = isoDay(Date.parse(`${r.to}T00:00:00Z`) + 6 * DAY);
  const first = r.orders.slice(0, FIRST);
  const shown = open === null ? undefined : first[open];
  return (
    <Section
      title="Orders to check"
      action={r.orders.length > FIRST && <button type="button" onClick={() => (setAll(!all), setOpen(null))} className={link}>{all ? "Show fewer" : `See all ${r.orders.length}`}</button>}
    >
      {all ? (
        <DataGrid label="Orders to check" noun={["order", "orders"]} columns={ORDER_COLUMNS} rows={r.orders} rowKey={orderKey} fileName={`mon-cafe-payout-check-orders-${r.from}-to-${end}`} empty="" detail={(o, nav) => <OrderDetail o={o} {...nav} />} />
      ) : first.length ? (
        <Table<OrderRow>
          label="Orders to check"
          name="Order"
          rows={first}
          rowKey={orderKey}
          nameOf={(o) => <button type="button" onClick={() => setOpen(first.indexOf(o))} className={link}>{o.id}</button>}
          columns={[
            { label: "App", left: true, of: (o) => <AppLabel app={o.app} /> },
            { label: "Store", left: true, of: (o) => o.outlet },
            { label: "Date", left: true, of: (o) => day(o.date, true) },
            { label: "What happened", left: true, of: (o) => <span className="rounded-circle bg-(--color-neutral-light) px-2 py-0.5 text-body-sm">{KIND[o.kind] ?? o.title}</span> },
            { label: "Order value", strong: true, of: (o) => exact(o.value) },
          ]}
        />
      ) : (
        <p className={cn("text-body-md", quiet)}>{checked ? `Every order checked for ${r.label} matches.` : `Orders for ${r.label} are checked once both the app reports and the POS data are uploaded.`}</p>
      )}
      {waiting > 0 && <p className={cn("text-body-sm", quiet)}>{orders(waiting)} {waiting === 1 ? "isn't" : "aren't"} checked yet, because one side isn&apos;t uploaded.</p>}
      {shown && <OrderDetail o={shown} onClose={() => setOpen(null)} onPrev={open! > 0 ? () => setOpen(open! - 1) : undefined} onNext={open! < first.length - 1 ? () => setOpen(open! + 1) : undefined} />}
    </Section>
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
