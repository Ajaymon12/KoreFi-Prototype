"use client";
// Mon' Cafe's Stock & orders dashboard: the Inventory agent's latest run (server/inventory → inventoryReport, stored
// by Update Dashboard). Laid out like the labor dashboards: cards in a grey tray, then one grid table per outlet with
// each item's count, keep level, status and the cases ordered, and the orders by supplier with their email.
// Report only: the outlet manager approves orders in Telegram.
// Counts shared from the phone app, and what managers approve there, show live (PhoneCounts). With both, two tabs.
import { Sparkles } from "lucide-react";
import { CardTray, SearchBox, bad, good, grid, gridTable, headRowOf, nameCellOf, reportCard, rowCls, strongRow, useScrolled } from "@/components/finance/reportParts";
import { PinButton, ScheduleControl } from "@/components/mvp3/AgentDashboard";
import { Note } from "@/components/mvp3/pageParts";
import { PageHeader } from "@/components/shell/PageHeader";
import { PhoneCounts } from "./PhoneCounts";
import { useStock } from "./useStock";
import { useLocked } from "./DemoLock";
import { Tabs, TabsList, TabsTrigger } from "@/components/shadcn/tabs";
import { Skeleton } from "@/components/shadcn/skeleton";
import type { InventoryReport } from "@/lib/moncafe/server/inventory";
import type { Dashboard } from "@/lib/mvp3/dashboards";
import { cn } from "@/lib/utils";
import { useState } from "react";

type Props = { d: Dashboard; actions?: React.ReactNode };
type Outlet = InventoryReport["outlets"][number];

const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const { title, sub, big } = reportCard;
const card = cn(reportCard.card, "@2xl/cards:flex-1 @2xl/cards:basis-0 @max-4xl/cards:p-4");

const STATUS: Record<string, { label: string; tone?: string }> = {
  order: { label: "Order today", tone: bad },
  late: { label: "Too late: buy locally", tone: bad },
  later: { label: "Ordered on another day" },
  low: { label: "Low after today" },
  enough: { label: "Enough", tone: good },
  uncounted: { label: "Not counted" },
};
const STATE: Record<string, string> = { asked: "Counting", counted: "Counted", late: "Count not finished", approve: "Waiting for the manager", approved: "Ordered", skipped: "Not ordered" };
const EMAIL: Record<string, string> = { sent: "Emailed", draft: "Draft saved", failed: "Not sent" };

function Page({ d, actions, children }: Props & { children: React.ReactNode }) {
  const locked = useLocked();
  return (
    <>
      <PageHeader
        title={d.title}
        actions={!locked &&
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

function OutletTable({ o, scrolled }: { o: Outlet; scrolled?: ReturnType<typeof useScrolled>["scrolled"] }) {
  const cell = cn(grid, "h-11 px-3 text-left align-middle tabular-nums");
  const figure = cn(cell, "text-right");
  const nameCell = nameCellOf(scrolled);
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-baseline gap-x-2 px-4">
        <h2 className="text-heading-sm text-(--color-text-primary)">{o.outlet}</h2>
        <span className="text-body-sm text-(--color-text-secondary)">
          {STATE[o.state] ?? o.state}
          {o.note ? ` (${o.note})` : ""} · counted by {o.person}, {o.counted} of {o.total}
          {o.plan ? ` · ${o.plan}` : ""}
          {o.orderTotal ? ` · ${usd(o.orderTotal)}` : ""}
        </span>
      </div>
      <div className="px-4">
        <table className={gridTable}>
          <thead>
            <tr className={headRowOf(false, scrolled)}>
              <th className={nameCell}>Item</th>
              <th className={figure}>Count</th>
              <th className={figure}>Keep</th>
              <th className={cell}>Status</th>
              <th className={figure}>Order</th>
              <th className={cell}>Supplier</th>
            </tr>
          </thead>
          <tbody>
            {o.items.map((i) => (
              <tr key={i.name} className={rowCls}>
                <th scope="row" className={nameCell}>
                  {i.name}
                  {i.unit !== "each" && <span className="text-(--color-text-secondary)"> · {i.unit}</span>}
                </th>
                <td className={figure}>{i.count ?? "–"}</td>
                <td className={figure}>{i.keep}</td>
                <td className={cn(cell, i.status && STATUS[i.status]?.tone)} title={i.why}>
                  {i.status ? STATUS[i.status].label : "–"}
                  {i.status && i.status !== "enough" && i.why && i.why !== "not counted" && <span className="text-(--color-text-secondary)"> · {i.why}</span>}
                </td>
                <td className={figure}>{i.cases ? `${i.cases}${i.cost ? ` · ${usd(i.cost)}` : ""}` : ""}</td>
                <td className={cell}>{i.supplier}</td>
              </tr>
            ))}
            {o.suppliers.map((s) => (
              <tr key={s.name} className={cn(rowCls, strongRow)}>
                <th scope="row" className={nameCell}>
                  🚚 {s.name}
                </th>
                <td className={cell} colSpan={3}>
                  {s.lines}
                </td>
                <td className={figure}>{usd(s.total)}</td>
                <td className={cell}>
                  arrives {s.arrives}
                  {s.email ? ` · ${EMAIL[s.email]}` : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** How often an open page looks for a new count or approval. */
const EVERY = 4_000;

export function InventoryDashboard({ d, actions }: Props) {
  const { all, problem } = useStock(undefined, EVERY);
  const [picked, setPicked] = useState<"phone" | "agent" | null>(null);
  // Only the phone counts, while the agents aren't shown.
  const locked = useLocked();
  const ran = !locked && !!(d.live?.data as InventoryReport | undefined)?.outlets;
  if (!all && !problem)
    return (
      <Page d={d} actions={actions}>
        <div role="status" aria-label="Loading the stock" className="space-y-3 p-4">
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </Page>
    );
  // The newer of the two first.
  const newest = all?.reduce((t, o) => Math.max(t, Date.parse(o.at), Date.parse(o.order?.at ?? o.at)), 0) ?? 0;
  const view = !all?.length ? "agent" : !ran ? "phone" : (picked ?? (newest >= Date.parse(d.live!.at) ? "phone" : "agent"));
  const tabs = !!all?.length && ran && (
    <Tabs value={view} onValueChange={(v) => setPicked(v as typeof view)} className="h-10 shrink-0 border-b border-(--color-border-default) px-1">
      <TabsList variant="line">
        <TabsTrigger value="phone">Phone counts</TabsTrigger>
        <TabsTrigger value="agent">Agent’s last run</TabsTrigger>
      </TabsList>
    </Tabs>
  );
  if (locked && !all?.length)
    return (
      <Page d={d}>
        <div className="p-4">
          <Note title="No stock counted yet" text={problem || "Counts staff share from the phone app show here straight away."} />
        </div>
      </Page>
    );
  if (view === "agent") return <AgentRun d={d} actions={actions} tabs={tabs} />;
  return (
    <Page d={d} actions={actions}>
      {tabs}
      <PhoneCounts stocks={all!} problem={problem} />
    </Page>
  );
}

function AgentRun({ d, actions, tabs }: Props & { tabs: React.ReactNode }) {
  const r = d.live?.data as InventoryReport | undefined;
  const [query, setQuery] = useState("");
  const { scrolled, onScroll } = useScrolled();
  if (!r?.outlets)
    return (
      <Page d={d} actions={actions}>
        <div className="p-4">
          <Note title="The Inventory agent hasn't run yet" text="Counts staff share from the phone app show here straight away. The agent also asks staff on shift for the stock count every morning at 7 AM. Open the agent and click Test Flow, or write “stock count” to the bot, to start one now." />
        </div>
      </Page>
    );
  const q = query.trim().toLowerCase();
  const outlets = r.outlets.filter((o) => !q || o.outlet.toLowerCase().includes(q) || o.items.some((i) => i.name.toLowerCase().includes(q)));
  const t = r.totals;
  const flagged = r.outlets.flatMap((o) => o.items.filter((i) => i.status === "late").map((i) => `${o.outlet}: ${i.name}, ${i.why}`));
  return (
    <Page d={d} actions={actions}>
      {tabs}
      <div onScroll={onScroll} className="min-h-0 flex-1 overflow-auto contain-paint">
        <div className="sticky left-0 z-[4] flex flex-wrap items-center gap-2 px-4 pt-3">
          <SearchBox value={query} onChange={setQuery} label="Search outlets and items" />
          <span className="text-body-sm text-(--color-text-secondary)">Count of {r.dateLabel}</span>
        </div>
        <div className="sticky left-0 px-4 py-3">
          <CardTray label="Today's order, the count and what stands out" className="@2xl/cards:flex-row">
            <div className={card}>
              <p className={title}>Ordered today</p>
              <p className={big}>{usd(t.ordered)}</p>
              <p className={sub}>{t.emailed ? `${t.emailed} supplier emails sent` : t.drafts ? `${t.drafts} email drafts saved` : "No order confirmed yet"}</p>
            </div>
            <div className={card}>
              <p className={title}>The count</p>
              <p className={big}>{`${r.outlets.filter((o) => o.counted === o.total).length} of ${r.outlets.length + r.nobody.length}`}</p>
              <p className={sub}>{`outlets counted · ${t.odd} odd ${t.odd === 1 ? "number" : "numbers"} caught · ${t.fixed} ${t.fixed === 1 ? "correction" : "corrections"}`}</p>
            </div>
            <div className={card}>
              <p className={cn(title, "flex items-center gap-1.5")}>
                <Sparkles aria-hidden className="size-4 text-(--color-primary)" />
                What stands out
              </p>
              <ul className="space-y-1 text-body-sm text-(--color-text-primary)">
                {flagged.length ? flagged.slice(0, 3).map((l) => <li key={l}>⚠️ {l}</li>) : <li>Nothing runs out before its delivery.</li>}
                {r.nobody.length > 0 && <li className="text-(--color-text-secondary)">Not asked: {r.nobody.join(", ")} (nobody on shift is on Telegram or WhatsApp)</li>}
              </ul>
            </div>
          </CardTray>
        </div>
        <div className="space-y-6 pb-6">
          {outlets.map((o) => (
            <OutletTable key={o.outlet} o={o} scrolled={scrolled} />
          ))}
        </div>
      </div>
    </Page>
  );
}
