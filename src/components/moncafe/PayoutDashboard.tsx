"use client";
// Mon' Cafe's Payout check dashboard (Figma "Payouts dashboard" › weekly timing & edge cases): any weeks, outlets and
// apps, worked out by server/payouts → payoutWeeks. What was paid, what the apps kept and whether every order matched the
// POS; the same by app; then the orders to check in the data grid (components/ui/DataGrid: sort, select, copy, Excel).
// A report that isn't uploaded shows as "–" and is named in the notice, never as zero. Report only.
import { useState } from "react";
import { ExternalLink, Store, TriangleAlert } from "lucide-react";
import { CardTray, grid, gridTable, headRowOf, nameCellOf, reportCard, rowCls, strongRow, useScrolled } from "@/components/finance/reportParts";
import { PinButton, ScheduleControl } from "@/components/mvp3/AgentDashboard";
import { Skeleton } from "@/components/shadcn/skeleton";
import { PageHeader } from "@/components/shell/PageHeader";
import { DataGrid, type GridColumn } from "@/components/ui/DataGrid";
import { DetailDrawer, DetailList, DrawerSection } from "@/components/ui/DetailDrawer";
import { MultiSelectChip } from "@/components/ui/MultiSelectChip";
import { AppName } from "@/components/ui/ReportTable";
import { WeekPicker, type Weeks } from "@/components/ui/WeekPicker";
import { asset } from "@/lib/asset";
import { mc, useMc } from "@/lib/moncafe/client";
import { MONCAFE_STORES } from "@/lib/moncafe/outlets";
import { DAY, DEFAULT_TZ, isoDay, zoned } from "@/lib/moncafe/time";
import type { OrderRow, PayoutWeeks } from "@/lib/moncafe/server/payouts";
import type { Dashboard } from "@/lib/mvp3/dashboards";
import { cn } from "@/lib/utils";

type AppRow = PayoutWeeks["byApp"][number];

const APPS = ["DoorDash", "Uber Eats", "Grubhub"] as const;
const OUTLETS = MONCAFE_STORES.map((o) => o.name);
const LIMIT = 30; // The most the apps should keep, in %.
const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const num = (n: number) => n.toLocaleString("en-US");
const orders = (n: number) => `${num(n)} ${n === 1 ? "order" : "orders"}`;
const signed = (n: number) => `${Math.round(n) < 0 ? "−" : "+"}${usd(Math.abs(n))}`;
const list = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
const day = (iso: string, weekday = false) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { ...(weekday && { weekday: "short" }), month: "short", day: "numeric", timeZone: "UTC" });
const slug = (app: string) => app.toLowerCase().replace(" ", "");
const { title, sub, big } = reportCard;
const card = cn(reportCard.card, "@2xl/cards:flex-1 @2xl/cards:basis-0 @max-4xl/cards:p-4");
const foot = "mt-auto flex justify-between gap-3 border-t border-(--color-border-default) pt-3 text-body-sm text-(--color-text-secondary)";

const KIND: Record<string, string> = { unpaid: "Not paid", ghost: "App cancelled, kitchen made it", closed: "Store closed", offline: "Tablet offline", amount: "Amounts differ", missing: "Not in your POS", pos_only: "Not on the app's report" };

function AppLogo({ app, dim }: { app: string; dim?: boolean }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={asset(`/dashboard/${slug(app)}.png`)} alt="" width={16} height={16} className={cn("size-4 shrink-0 rounded-[2px] object-cover", dim && "opacity-40")} />;
}

/** What's missing, in words, or null when every report is in. */
function noticeOf(r: PayoutWeeks): { title: string; text: string } | null {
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

/** Paid, week by week. The last point is the newest week. */
function Trend({ points }: { points: PayoutWeeks["trend"] }) {
  if (points.length < 2) return null;
  const [lo, hi] = [Math.min(...points.map((p) => p.paid)), Math.max(...points.map((p) => p.paid))];
  const at = points.map((p, i) => [(i / (points.length - 1)) * 100, 90 - ((p.paid - lo) / (hi - lo || 1)) * 80] as const);
  const end = at[at.length - 1];
  return (
    <div role="img" aria-label={`Paid each week, from ${usd(points[0].paid)} (${points[0].week}) to ${usd(points.at(-1)!.paid)} (${points.at(-1)!.week})`} title={`${points.length} weeks: ${usd(lo)} to ${usd(hi)}`} className="relative mr-1.5 h-14">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden className="size-full overflow-visible">
        <polyline points={at.map((p) => p.join(",")).join(" ")} fill="none" stroke="var(--gray-1000)" strokeWidth="1.25" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      </svg>
      <span aria-hidden className="absolute size-2 -translate-1/2 rounded-circle bg-(--brand-900)" style={{ left: `${end[0]}%`, top: `${end[1]}%` }} />
    </div>
  );
}

const FEES = [
  { key: "commission", label: "Commission", color: "bg-(--brand-900)" },
  { key: "promotions", label: "Promos", color: "bg-(--gray-900)" },
  { key: "ads", label: "Ads", color: "bg-(--gray-700)" },
  { key: "errorCharges", label: "Chargebacks", color: "bg-(--gray-500)" },
] as const;

function Cards({ r }: { r: PayoutWeeks }) {
  const t = r.totals;
  const sum = (f: (a: AppRow) => number) => r.byApp.reduce((s, a) => s + f(a), 0);
  const [checked, toCheck, waiting] = [sum((a) => a.checked), sum((a) => a.toCheck), sum((a) => a.waiting)];
  const all = checked + waiting || 1;
  const only = r.byApp.length === 1 ? r.byApp[0].app : null;
  return (
    <CardTray label="What you were paid, what the apps kept and the orders matched" className="@2xl/cards:flex-row">
      <div className={card}>
        <div>
          <p className={title}>Paid</p>
          <p className="flex flex-wrap items-center gap-x-2.5">
            <span className={big}>{t ? usd(t.paid) : "–"}</span>
            {r.change && (
              <span className={cn("rounded-small px-1.5 py-0.5 text-body-sm", r.change.amount < 0 ? "bg-(--red-200) text-(--red-1100)" : "bg-(--green-200) text-(--green-1100)")}>
                {signed(r.change.amount)} vs {r.weeks === 1 ? "the week before" : `the ${r.weeks} weeks before`}
                {r.change.apps < r.byApp.length && ` · ${r.change.apps} ${r.change.apps === 1 ? "app" : "apps"}`}
              </span>
            )}
          </p>
        </div>
        <Trend points={r.trend} />
        <p className={foot}>
          App sales <span className="text-(--color-text-primary) tabular-nums">{t ? usd(t.sales) : "–"}</span>
        </p>
      </div>
      <div className={card}>
        <div>
          <p className={title}>{only ? `${only} kept` : "The apps kept"}</p>
          <p className={cn(big, t && t.keptPct > LIMIT && "text-(--color-text-danger)")}>{t ? `${t.keptPct.toFixed(1)}%` : "–"}</p>
          <p className={sub}>of {only ?? "app"} sales</p>
        </div>
        {t && (
          <div className="space-y-2">
            <div aria-hidden className="flex h-2 gap-px overflow-hidden rounded-circle">
              {FEES.filter((f) => t[f.key] > 0).map((f) => (
                <span key={f.key} className={f.color} style={{ width: `${(t[f.key] / (t.sales - t.paid)) * 100}%` }} />
              ))}
            </div>
            <ul className="flex flex-wrap gap-x-3 gap-y-0.5 text-body-sm text-(--color-text-secondary)">
              {FEES.map((f) => (
                <li key={f.key} className="flex items-center gap-1.5">
                  <span aria-hidden className={cn("size-1.5 rounded-circle", f.color)} />
                  {f.label} <span className="text-(--color-text-primary) tabular-nums">{usd(t[f.key])}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className={foot}>
          Limit <span className="text-(--color-text-primary) tabular-nums">{LIMIT}%</span>
        </p>
      </div>
      <div className={card}>
        <div>
          <p className={title}>Orders matched</p>
          <p className={big}>{checked ? num(checked - toCheck) : "–"}</p>
          <p className={sub}>{checked ? `of ${orders(checked)} checked against your POS` : "Waiting for reports"}</p>
        </div>
        <div className="space-y-2">
          <div aria-hidden className="flex h-2 overflow-hidden rounded-circle bg-(--gray-300)">
            <span className="bg-(--green-900)" style={{ width: `${((checked - toCheck) / all) * 100}%` }} />
            <span className="bg-(--brand-900)" style={{ width: `${(toCheck / all) * 100}%`, minWidth: toCheck ? 2 : 0 }} />
          </div>
          <ul className="space-y-1 text-body-sm">
            {r.byApp.map((a) => (
              <li key={a.app} className="flex items-center gap-2 text-(--color-text-secondary)">
                <AppLogo app={a.app} dim={!a.checked} />
                <span className="min-w-0 flex-1 truncate">{a.app}</span>
                {a.toCheck > 0 && <span className="text-(--color-text-clickable)">{a.toCheck} to check</span>}
                <span className={cn("tabular-nums", a.checked > 0 && "text-(--color-text-primary)")}>{a.checked ? `${num(a.checked - a.toCheck)} of ${num(a.checked)}` : `${num(a.waiting)} not checked`}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className={foot}>
          {orders(toCheck)} to check <span className="text-(--color-text-primary) tabular-nums">{checked ? exact(sum((a) => a.toCheckValue)) : "–"}</span>
        </p>
      </div>
    </CardTray>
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
  { label: "Apps kept", of: (m) => <span className={cn(m.keptPct > LIMIT && "text-(--red-1100)")}>{Math.round(m.keptPct)}%</span> },
];

function ByApp({ r, scrolled }: { r: PayoutWeeks; scrolled: { x: boolean; y: boolean } }) {
  const figure = cn(grid, "h-11 px-3 text-right align-middle whitespace-nowrap tabular-nums");
  const name = cn(nameCellOf(scrolled), "whitespace-nowrap");
  const cells = (l: Line) => COLUMNS.map((c) => <td key={c.label} className={cn(figure, c.strong && "font-medium")}>{l.money ? c.of(l.money, l) : "–"}</td>);
  return (
    <section aria-labelledby="by-app-h" className="space-y-2 pb-6">
      <h2 id="by-app-h" className="sticky left-0 w-fit px-4 text-heading-sm text-(--color-text-primary)">By app</h2>
      <div className="px-4">
        <table className={gridTable}>
          <thead>
            <tr className={headRowOf(false)}>
              <th className={name}>App</th>
              {COLUMNS.map((c) => <th key={c.label} className={figure}>{c.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {r.byApp.map((a) => (
              <tr key={a.app} className={rowCls}>
                <th scope="row" className={name}><AppName source={slug(a.app)} name={a.app} /></th>
                {cells(a)}
              </tr>
            ))}
            {r.byApp.length > 1 && (
              <tr className={cn(rowCls, strongRow)}>
                <th scope="row" className={cn(name, "font-medium")}>All apps</th>
                {cells({ money: r.totals, change: r.change && r.change.apps === r.byApp.length ? r.change.amount : null })}
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** When each report was uploaded: one line for a single week. */
function Uploads({ r }: { r: PayoutWeeks }) {
  return (
    <div className="sticky left-0 space-y-1 px-4 pb-6 text-body-sm text-(--color-text-secondary)">
      {r.weeks === 1 && (
        <ul aria-label="Reports" className="flex flex-wrap gap-x-4 gap-y-1">
          {r.uploads.map((u) => (
            <li key={u.source}>
              <span className="text-(--color-text-primary)">{u.source}</span> {u.uploaded ? `Uploaded ${day(u.uploaded, true)}` : "Not uploaded"}
            </li>
          ))}
        </ul>
      )}
      <p>Sample data. The apps&apos; payout reports are compared with the POS, not with your bank.</p>
    </div>
  );
}

const GAP = /[?&]gap=([a-z-]+)/;

export function PayoutDashboard({ d, actions }: { d: Dashboard; actions?: React.ReactNode }) {
  const [today] = useState(() => {
    const z = zoned(new Date(), DEFAULT_TZ);
    return Date.UTC(z.year, z.month - 1, z.day);
  });
  const lastWeek = isoDay(today - (((new Date(today).getUTCDay() + 6) % 7) + 7) * DAY);
  const [weeks, setWeeks] = useState<Weeks>({ from: lastWeek, to: lastWeek });
  const [apps, setApps] = useState<string[]>([]);
  const [outlets, setOutlets] = useState<string[]>([]);
  // ?gap=doordash, grubhub-days, apps or pos shows a week with that missing (server/payouts → GAPS).
  const [gap] = useState(() => (typeof window === "undefined" ? undefined : GAP.exec(window.location.search)?.[1]));
  const query = new URLSearchParams([["from", weeks.from], ["to", weeks.to], ...apps.map((a) => ["app", a]), ...outlets.map((o) => ["outlet", o]), ...(gap ? [["gap", gap]] : [])]).toString();
  const { data, error, reload } = useMc(() => mc.payoutWeeks(query).then((r) => ({ r, query })), query);
  const { scrolled, onScroll } = useScrolled();
  const r = data?.r;
  // While other weeks load, the last ones stay, dimmed.
  const old = !!data && data.query !== query;
  const notice = r && noticeOf(r);
  const filtered = apps.length > 0 || outlets.length > 0;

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
      <div onScroll={onScroll} className="min-h-0 flex-1 overflow-auto contain-paint">
        <div className="sticky left-0 z-[5] flex flex-wrap items-center gap-2 px-4 pt-3">
          <WeekPicker value={weeks} onChange={setWeeks} today={isoDay(today)} back={26} most={12} />
          <MultiSelectChip label="Outlets" noun="outlets" icon={Store} options={OUTLETS.map((o) => ({ value: o, label: o }))} value={outlets} onChange={setOutlets} />
          <MultiSelectChip label="Apps" noun="apps" options={APPS.map((a) => ({ value: a, label: a, mark: <AppLogo app={a} /> }))} value={apps} onChange={setApps} />
          {filtered && (
            <button type="button" onClick={() => (setApps([]), setOutlets([]))} className="h-8 rounded-medium px-2 text-menu-sm text-(--color-text-secondary) outline-none hover:text-(--color-text-primary) focus-visible:outline-2 focus-visible:outline-(--color-focus-primary)">
              Clear filters
            </button>
          )}
        </div>

        {error && (!r || old) ? (
          <div role="alert" className="flex flex-wrap items-center gap-2 px-4 py-6 text-body-md text-(--color-text-secondary)">
            Couldn&apos;t load these weeks. {error.message}
            <button type="button" onClick={reload} className="text-(--color-text-clickable) hover:underline">Try again</button>
          </div>
        ) : !r ? (
          <div aria-busy="true" aria-label="Loading" className="space-y-4 p-4">
            <Skeleton className="h-56 w-full rounded-large" />
            <Skeleton className="h-44 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        ) : (
          <div aria-busy={old} className={cn("transition-opacity duration-200", old && "opacity-50")}>
            {notice && (
              <div role="status" className="sticky left-0 px-4 pt-3">
                <div className="flex gap-2.5 rounded-medium border border-(--amber-500) bg-(--amber-200) px-3 py-2.5">
                  <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-(--amber-1100)" />
                  <div>
                    <p className="text-body-md font-medium text-(--color-text-primary)">{notice.title}</p>
                    <p className="text-body-sm text-(--color-text-secondary)">{notice.text}</p>
                  </div>
                </div>
              </div>
            )}
            <div className="sticky left-0 px-4 py-3">
              <Cards r={r} />
            </div>
            <ByApp r={r} scrolled={scrolled} />
            <OrdersToCheck r={r} />
            <Uploads r={r} />
          </div>
        )}
      </div>
    </>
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

function OrdersToCheck({ r }: { r: PayoutWeeks }) {
  const checked = r.byApp.some((a) => a.checked);
  const waiting = r.byApp.reduce((s, a) => s + a.waiting, 0);
  const end = isoDay(Date.parse(`${r.to}T00:00:00Z`) + 6 * DAY);
  return (
    <section aria-labelledby="orders-h" className="sticky left-0 space-y-2 px-4 pb-6">
      <h2 id="orders-h" className="text-heading-sm text-(--color-text-primary)">Orders to check</h2>
      <DataGrid label="Orders to check" noun={["order", "orders"]} columns={ORDER_COLUMNS} rows={r.orders} rowKey={orderKey} fileName={`mon-cafe-payout-check-orders-${r.from}-to-${end}`} empty={checked ? `Every order checked for ${r.label} matches.` : `Orders for ${r.label} are checked once both the app reports and the POS data are uploaded.`} detail={(o, nav) => <OrderDetail o={o} {...nav} />} />
      {waiting > 0 && <p className="text-body-sm text-(--color-text-secondary)">{orders(waiting)} {waiting === 1 ? "isn't" : "aren't"} checked yet, because one side isn&apos;t uploaded.</p>}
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
