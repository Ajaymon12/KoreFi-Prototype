"use client";
import { Tabs, TabsList, TabsTrigger } from "@/components/shadcn/tabs";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { Segmented } from "@/components/finance/parts";
import { AppName } from "@/components/ui/ReportTable";
import { usd } from "@/lib/mvp3/runs";
import { APP_KEYS, before, net, totalOf, type AppFig, type HomeApp, type OutletFig } from "@/lib/mvp3/home";

// The page structure Home set (Figma "Korefi – Agents" › Home · scenarios), shared by Home and the dashboards a chat
// opens (Payouts, Chargebacks), so they read as one product:
//  - a tab row with the page's controls at its right end (period, $ / %, filters), one hairline under it;
//  - figures as a row of tiles in one bordered card, split by hairlines;
//  - sections: a 14px title row inset 12px, then a bordered white card (tables flush to its edges);
//  - 40px between sections.
// Which part to use for what on an agent's dashboard: docs/agent-dashboard-guidelines.md

export const inset = "outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--color-focus-primary)";
export const card = "rounded-large border border-(--color-border-default) bg-(--color-background-secondary)";

/** The page's tabs, with its controls at the right end of the same row. Panels use id `${id}-${value}`. */
export function PageTabs<T extends string>({ id, tabs, value, onChange, trailing }: { id: string; tabs: { value: T; label: string }[]; value: T; onChange: (v: T) => void; trailing?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-(--color-border-default)">
      {/* The selected tab's underline in the brand orange (Figma). */}
      <Tabs value={value} onValueChange={(v) => onChange(v as T)} className="min-w-0 flex-1">
        <TabsList variant="line">
          {tabs.map((t) => (
            <TabsTrigger key={t.value} value={t.value} aria-controls={`${id}-${t.value}`} className="after:bg-(--color-primary)">
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {trailing && <div className="flex flex-wrap items-center gap-2 pb-1">{trailing}</div>}
    </div>
  );
}

export type Unit = "usd" | "pct";
/** $ or %: a table's figures as money, or as a share of each column's sales. */
export function ShowAs({ value, onChange }: { value: Unit; onChange: (u: Unit) => void }) {
  return (
    <Segmented<Unit>
      label="Show as"
      value={value}
      onChange={onChange}
      options={[
        { key: "usd", label: "$" },
        { key: "pct", label: "%" },
      ]}
    />
  );
}

/** One home section: a title row (inset to line up with the content), then the content. */
export function Section({ id, title, aside, children, className, sectionRef }: { id: string; title: string; aside?: React.ReactNode; children: React.ReactNode; className?: string; sectionRef?: React.Ref<HTMLElement> }) {
  return (
    <section ref={sectionRef} aria-labelledby={`${id}-h`} className={cn("scroll-mt-4 space-y-2", className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-0.5">
        <h2 id={`${id}-h`} className="text-body-md font-medium text-(--color-text-primary)">
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** An empty panel: what's missing and when it will show. */
export function Note({ title, text }: { title: string; text: string }) {
  return (
    <div className={cn(card, "px-5 py-6")}>
      <p className="text-body-md font-medium text-(--color-text-primary)">{title}</p>
      <p className="mt-0.5 text-body-md text-(--color-text-secondary)">{text}</p>
    </div>
  );
}

/** A tile: label, the figure, one line under it. `onOpen` makes it a button whose hint (`hint`) shows on hover. */
export type Stat = { label: string; value: string; sub: React.ReactNode; tone?: "success" | "danger"; onOpen?: () => void; hint?: string };

/** Figures in one bordered card, split by hairlines. `caption`: a line above them (what they're totals of). */
export function StatTiles({ stats, caption }: { stats: Stat[]; caption?: React.ReactNode }) {
  const cols = stats.length >= 4 ? "sm:grid-cols-2 lg:grid-cols-4" : stats.length === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2";
  return (
    <div className={cn(card, "overflow-hidden")}>
      {caption && <p className="border-b border-(--color-border-default) px-5 py-2.5 text-body-sm text-(--color-text-secondary)">{caption}</p>}
      <div className={cn("grid gap-px bg-(--color-border-default)", cols)}>
        {stats.map((s) =>
          s.onOpen ? (
            <button key={s.label} type="button" onClick={s.onOpen} className={cn("group relative flex flex-col gap-1.5 bg-(--color-background-secondary) p-5 text-left transition-colors hover:bg-(--color-neutral-lightest)", inset)}>
              <StatBody s={s} />
              {/* Out of the flow, so the label keeps its full width until hover; it covers the label's end when they meet. */}
              <span className="absolute top-5 right-5 inline-flex items-center gap-0.5 bg-(--color-neutral-lightest) pl-2 text-body-sm text-(--color-text-clickable) opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                {s.hint ?? "Breakdown"} <ChevronRight aria-hidden className="size-3.5" />
              </span>
            </button>
          ) : (
            <div key={s.label} className="flex flex-col gap-1.5 bg-(--color-background-secondary) p-5">
              <StatBody s={s} />
            </div>
          ),
        )}
      </div>
    </div>
  );
}

function StatBody({ s }: { s: Stat }) {
  const tone = s.tone === "success" ? "text-(--color-text-success)" : s.tone === "danger" ? "text-(--color-text-danger)" : "text-(--color-text-primary)";
  return (
    <>
      <span className="truncate text-body-sm text-(--color-text-secondary)">{s.label}</span>
      <span className={cn("block text-jumbo-sm tabular-nums", tone)}>{s.value}</span>
      <span className="block text-body-sm text-(--color-text-secondary)">{s.sub}</span>
    </>
  );
}

// ───────── Revenue & payout ─────────

export const APP_SOURCE: Record<HomeApp, { source: string; name: string }> = { doordash: { source: "doordash", name: "DoorDash" }, uber: { source: "ubereats", name: "Uber Eats" }, grubhub: { source: "grubhub", name: "Grubhub" } };

/** A row of the Revenue & payout table: its figure, and whether it's taken off (−) or given back (+). */
type Line = { label: string; get: (f: AppFig) => number; sign?: -1 | 1; subtotal?: boolean; strong?: boolean; count?: boolean; success?: boolean };
const LINES: Line[] = [
  { label: "Gross sales", get: (f) => f.sales },
  { label: "Commission", get: (f) => f.commission, sign: -1 },
  { label: "Marketing (ads)", get: (f) => f.ads, sign: -1 },
  { label: "Promos", get: (f) => f.promos, sign: -1 },
  { label: "Payout before errors", get: before, subtotal: true },
  { label: "Errors (chargebacks)", get: (f) => f.errors, sign: -1 },
  { label: "Won back", get: (f) => f.won, sign: 1, success: true },
  { label: "Net payout", get: net, subtotal: true, strong: true },
  { label: "Orders", get: (f) => f.orders, count: true },
];

function cell(line: Line, f: AppFig, unit: Unit) {
  const v = line.get(f);
  if (line.count) return Math.round(v).toLocaleString("en-US");
  const sign = v && line.sign ? (line.sign < 0 ? "−" : "+") : "";
  return unit === "pct" ? `${sign}${((Math.abs(v) / (f.sales || 1)) * 100).toFixed(1)}%` : `${sign}${usd(Math.abs(v))}`;
}

/** Each app's sales down to what it paid, with a Total column. `highlight`: an app the chat asked about. */
export function PayoutTable({ figs, unit, highlight }: { figs: Record<HomeApp, AppFig>; unit: Unit; highlight?: HomeApp }) {
  const cols: { key: string; head: React.ReactNode; f: AppFig }[] = [
    ...APP_KEYS.map((k) => ({ key: k, head: <AppName {...APP_SOURCE[k]} />, f: figs[k] })),
    { key: "total", head: "Total", f: totalOf(figs) },
  ];
  return (
    <div className={cn(card, "overflow-x-auto")}>
      <table className="w-full min-w-[640px] border-collapse text-body-md tabular-nums">
        <thead>
          <tr className="h-9 border-b border-(--color-border-default) bg-(--color-neutral-lightest) text-body-sm">
            <th scope="col" className="px-3">
              <span className="sr-only">Line</span>
            </th>
            {cols.map((c) => (
              <th key={c.key} scope="col" className={cn("w-[17%] border-l border-(--color-border-default) px-3 text-right font-normal", c.key === highlight ? "text-(--color-text-primary)" : "text-(--color-text-tertiary)")}>
                <span className="flex justify-end [&_img]:size-4 [&>span]:gap-2">{c.head}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {LINES.map((l) => (
            <tr key={l.label} className={cn("h-10 border-b border-(--color-border-default) last:border-b-0", l.subtotal && "bg-(--color-neutral-lightest)")}>
              <th scope="row" className={cn("px-3 text-left text-(--color-text-primary)", l.strong ? "bg-(--brand-200) font-medium" : "font-normal")}>
                {l.label}
              </th>
              {cols.map((c) => (
                <td
                  key={c.key}
                  className={cn(
                    "border-l border-(--color-border-default) px-3 text-right",
                    l.strong && "font-medium",
                    l.success ? "bg-(--color-success-lightest) text-(--color-success-darkest)" : c.key === highlight ? "bg-(--brand-200) text-(--color-text-primary)" : cn("text-(--color-text-primary)", l.strong ? "bg-(--brand-200)" : c.key === "total" && "bg-(--color-neutral-lightest)"),
                  )}
                >
                  {cell(l, c.f, unit)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ───────── By outlet ─────────

export const OUTLETS_SHOWN = 7;

/** Sales per outlet, biggest first: a bar split into the apps and the rest (its length is the outlet's size next to the
 *  biggest one), then the figures. In % each bar is the outlet's own mix, full width. */
export function OutletTable({ rows, unit }: { rows: OutletFig[]; unit: Unit }) {
  const pct = unit === "pct";
  const sum = (r: OutletFig) => r.apps + r.instore;
  const shown = [...rows].sort((a, b) => sum(b) - sum(a)).slice(0, OUTLETS_SHOWN);
  const top = shown.length ? sum(shown[0]) || 1 : 1;
  const share = (n: number, r: OutletFig) => (sum(r) ? `${Math.round((n / sum(r)) * 100)}%` : "–");
  const line = "border-l border-(--color-border-default) px-3";
  const num = cn(line, "text-right");
  const head = "font-normal whitespace-nowrap";
  return (
    <div className={cn(card, "overflow-x-auto")}>
      <table className="w-full min-w-[760px] table-fixed border-collapse text-body-md tabular-nums">
        <thead>
          <tr className="h-9 border-b border-(--color-border-default) bg-(--color-neutral-lightest) text-body-sm text-(--color-text-tertiary)">
            <th scope="col" className={cn(head, "px-3 text-left")}>Outlet</th>
            <th scope="col" className={cn(head, line, "w-[27%] text-left")}>Sales split</th>
            <th scope="col" className={cn(head, num, "w-[14%]")}>
              <Key className="bg-(--color-primary)" label="Delivery apps" />
            </th>
            <th scope="col" className={cn(head, num, "w-[17%]")}>
              <Key className="bg-(--gray-800)" label="In store & website" />
            </th>
            {/* In % the Delivery apps column already is the app share. */}
            {!pct && <th scope="col" className={cn(head, num, "w-[11%]")}>App share</th>}
            <th scope="col" className={cn(head, num, "w-[12%]")}>Total</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r.name} className="h-10 border-b border-(--color-border-default) last:border-b-0">
              <th scope="row" title={r.name} className="truncate px-3 text-left font-normal text-(--color-text-primary)">
                {r.name}
              </th>
              <td className={line}>
                <div aria-hidden className="flex h-2 overflow-hidden rounded-[2px]" style={{ width: `${pct ? 100 : (sum(r) / top) * 100}%` }}>
                  <span className="bg-(--color-primary)" style={{ width: `${(r.apps / (sum(r) || 1)) * 100}%` }} />
                  <span className="flex-1 bg-(--gray-800)" />
                </div>
              </td>
              <td className={cn(num, "text-(--color-text-primary)")}>{pct ? share(r.apps, r) : usd(r.apps)}</td>
              <td className={cn(num, "text-(--color-text-primary)")}>{pct ? share(r.instore, r) : usd(r.instore)}</td>
              {!pct && <td className={cn(num, "text-(--color-text-secondary)")}>{share(r.apps, r)}</td>}
              <td className={cn(num, "bg-(--color-neutral-lightest) font-medium text-(--color-text-primary)")}>{usd(sum(r))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
const Key = ({ className, label }: { className: string; label: string }) => (
  <span className="inline-flex items-center gap-1.5">
    <span aria-hidden className={cn("size-2 rounded-[2px]", className)} />
    {label}
  </span>
);
