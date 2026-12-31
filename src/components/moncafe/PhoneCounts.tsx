"use client";
// The desktop's live view of the stock: the counts staff share from the phone app, and the orders managers approve there.
// Part of Stock & orders (InventoryDashboard), laid out like it. Report only: approving is done on the phone.
import { CardTray, SearchBox, bad, good, grid, dataTable, headRowOf, nameCellOf, reportCard, rowCls, useScrolled } from "@/components/finance/reportParts";
import { isLowLine, orderOf, sentText, type OutletStock, type StockLine } from "@/lib/moncafe/stock";
import { after, casesText, needsOrder, orderLines, whyText } from "@/lib/moncafe/managerPractice";
import { cn } from "@/lib/utils";
import { dayText } from "@/lib/moncafe/delivery";
import { useDemoLock } from "@/lib/moncafe/demoLock";
import { useState } from "react";

const { title, sub, big } = reportCard;
const card = cn(reportCard.card, "@2xl/cards:flex-1 @2xl/cards:basis-0 @max-4xl/cards:p-4");
const SHOWN = 5;

const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();
const when = (iso: string) => {
  const t = new Date(iso);
  const time = t.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return isToday(iso) ? `today at ${time}` : `${t.toLocaleDateString("en-US", { month: "short", day: "numeric" })} at ${time}`;
};
const outletsText = (n: number) => `${n} ${n === 1 ? "outlet" : "outlets"}`;

function status(i: StockLine): { label: string; tone?: string } {
  if (i.count == null) return { label: i.na ? "Not today" : "Not counted" };
  if (isLowLine(i)) return { label: "Low", tone: bad };
  return i.low == null ? { label: "Counted" } : { label: "Enough", tone: good };
}

function OutletCount({ o, items, scrolled }: { o: OutletStock; items: StockLine[]; scrolled: ReturnType<typeof useScrolled>["scrolled"] }) {
  const cell = cn(grid, "h-11 px-3 text-left align-middle tabular-nums");
  const figure = cn(cell, "text-right");
  const order = orderOf(o);
  const lines = orderLines(o);
  const locked = useDemoLock();
  const nameCell = nameCellOf(scrolled);
  return (
    <section aria-label={o.outlet} className="space-y-2">
      <div className="flex flex-wrap items-baseline gap-x-2 px-4">
        <h2 className="text-heading-sm text-(--color-text-primary)">{o.outlet}</h2>
        <span className="text-body-sm text-(--color-text-secondary)">
          Counted by {o.by}, {when(o.at)}, {o.counted} of {o.items.length} items. {order ? `Order approved by ${order.by}, ${when(order.at)}. ${sentText(order, locked)}.${order.arrives ? ` Arrives ${dayText(order.arrives)}.` : ""}` : needsOrder(o) ? "Waiting for a manager to approve the order." : "Nothing to order."}
        </span>
        {o.notes.length > 0 && <p className="w-full text-body-sm text-(--color-text-primary)">Notes from staff: {o.notes.join("; ")}</p>}
      </div>
      <div className="px-4">
        <table className={dataTable}>
          <thead>
            <tr className={headRowOf(false, scrolled)}>
              <th className={nameCell}>Item</th>
              <th className={cell}>Place</th>
              <th className={figure}>Count</th>
              <th className={figure}>Buffer (minimum)</th>
              <th className={cell}>Status</th>
              <th className={cell}>Suggested order</th>
              <th className={cell}>Why</th>
              <th className={cell}>Approved order</th>
              <th className={figure}>After delivery</th>
            </tr>
          </thead>
          <tbody>
            {items.map((i) => {
              const s = status(i);
              const line = lines.find((l) => l.line.key === i.key);
              const approved = order?.lines.find((l) => l.key === i.key);
              // What's coming: what the manager approved, or the suggestion until then.
              const coming = order ? (approved?.cases ?? 0) : (line?.cases ?? 0);
              const then = line && coming ? after(line, coming) : null;
              return (
                <tr key={i.key} className={rowCls}>
                  <th scope="row" className={nameCell}>{i.name}</th>
                  <td className={cell}>{i.place}</td>
                  <td className={figure}>
                    {i.count == null ? "–" : `${i.count} ${i.count === 1 ? i.unit : i.units}`}
                    {i.count != null && i.at !== o.at && <span className="text-(--color-text-secondary)"> (from {when(i.at)})</span>}
                  </td>
                  <td className={figure}>{i.low ?? "–"}</td>
                  <td className={cn(cell, s.tone)}>{s.label}</td>
                  <td className={cell}>{line?.cases ? casesText(line, line.cases) : ""}</td>
                  <td className={cell}>{line?.cases ? whyText(line) : ""}</td>
                  <td className={cell}>{approved?.amount ?? ""}</td>
                  <td className={figure}>{then == null ? "" : `About ${then} ${then === 1 ? i.unit : i.units}`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function PhoneCounts({ stocks, problem }: { stocks: OutletStock[]; problem: string }) {
  const [query, setQuery] = useState("");
  const { scrolled, onScroll } = useScrolled();
  const q = query.trim().toLowerCase();
  // An outlet's name keeps all of its items, an item's name only that item.
  const shown = stocks.flatMap((o) => {
    const items = !q || o.outlet.toLowerCase().includes(q) ? o.items : o.items.filter((i) => i.name.toLowerCase().includes(q));
    return items.length ? [{ o, items }] : [];
  });
  const lows = shown.flatMap(({ o, items }) => items.filter(isLowLine).map((i) => ({ o, i })));
  const outlets = shown.map((x) => x.o);
  const waiting = outlets.filter((o) => needsOrder(o) && !orderOf(o));
  const approved = outlets.filter((o) => orderOf(o));
  const today = outlets.filter((o) => isToday(o.at));
  return (
    <div onScroll={onScroll} className="min-h-0 flex-1 overflow-auto contain-paint">
      <div className="sticky left-0 z-[4] flex flex-wrap items-center gap-2 px-4 pt-3">
        <SearchBox value={query} onChange={setQuery} label="Search outlets and items" />
        <span role="status" className="text-body-sm text-(--color-text-secondary)">{problem ? "Couldn’t get the latest. Trying again." : "Live from the phone app"}</span>
      </div>
      <div className="sticky left-0 px-4 py-3">
        <CardTray label="What's low, the orders and the counts" className="@2xl/cards:flex-row">
          <div className={card}>
            <p className={title}>Low items</p>
            <p className={big}>{lows.length}</p>
            <ul className="space-y-1 text-body-sm text-(--color-text-primary)">
              {lows.slice(0, SHOWN).map(({ o, i }) => <li key={`${o.outlet} ${i.key}`}>{o.outlet}: {i.name}, {i.count} of {i.low}</li>)}
              {lows.length > SHOWN && <li className="text-(--color-text-secondary)">{lows.length - SHOWN} more</li>}
              {!lows.length && <li className="text-(--color-text-secondary)">Nothing is below its minimum</li>}
            </ul>
          </div>
          <div className={card}>
            <p className={title}>Orders to approve</p>
            <p className={big}>{waiting.length}</p>
            <p className={sub}>{waiting.length ? waiting.map((o) => o.outlet).join(", ") : "None waiting"}{approved.length ? `. ${approved.length} approved` : ""}</p>
          </div>
          <div className={card}>
            <p className={title}>Counted today</p>
            <p className={big}>{today.length}</p>
            <p className={sub}>of {outletsText(outlets.length)} with a count</p>
          </div>
        </CardTray>
      </div>
      <div className="space-y-6 pb-6">
        {shown.map(({ o, items }) => <OutletCount key={o.outlet} o={o} items={items} scrolled={scrolled} />)}
        {!shown.length && <p className="px-4 text-body-md text-(--color-text-secondary)">No outlet or item matches “{query.trim()}”.</p>}
      </div>
    </div>
  );
}
