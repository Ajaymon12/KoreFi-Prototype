// The Get Sales Report step (and the AI Agent's get_sales) for a restaurant other than the demo: the sales it uploaded
// (server/sales), in the demo report's shape. Delivery-app fees aren't in those files, so none are given. Server only.
import { range, PERIOD_LABEL, salesReport, type Period } from "./data";
import { getKnowledge } from "./knowledge";
import { currentOrg, hasDemoData, NoDataError } from "./org";
import { salesLines } from "./sales";
import type { SalesLine } from "./salesFile";
import { zoned } from "../time";

const round = (n: number) => Math.round(n * 100) / 100;
const fmtDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

function sums(lines: SalesLine[]) {
  const sum = (k: "orders" | "gross" | "discounts" | "refunds") => round(lines.reduce((n, l) => n + l[k], 0));
  const gross = sum("gross");
  const discounts = sum("discounts");
  const refunds = sum("refunds");
  return { orders: sum("orders"), gross, discounts, refunds, net: round(gross - discounts - refunds) };
}
const by = <K extends "outlet" | "channel" | "date">(lines: SalesLine[], k: K) => [...lines.reduce((m, l) => m.set(l[k], [...(m.get(l[k]) ?? []), l]), new Map<string, SalesLine[]>())];

/** Sales for a period. With none uploaded for it, says so: a report of zeros would read as a closed restaurant. */
export async function salesFor(period: Period, at = new Date()) {
  if (hasDemoData()) return salesReport(period, at);
  const all = await salesLines();
  const name = currentOrg().name;
  if (!all.length) throw new NoDataError(`No sales have been uploaded for ${name} yet. Add them in Setup.`);
  // The day it is where the restaurant is, not on the server.
  const z = zoned(at, (await getKnowledge()).timezone);
  const r = range(period, new Date(z.year, z.month - 1, z.day, 12));
  const lines = all.filter((l) => l.date >= r.from && l.date <= r.to);
  if (!lines.length) throw new NoDataError(`No sales are uploaded for ${r.from === r.to ? fmtDay(r.from) : `${fmtDay(r.from)} to ${fmtDay(r.to)}`}. The latest day KoreFi has is ${fmtDay(all.at(-1)!.date)}. Upload newer sales in Setup.`);
  const days = by(lines, "date");
  const expected = Math.round((Date.parse(r.to) - Date.parse(r.from)) / 86_400_000) + 1;
  const have = new Set(days.map(([d]) => d));
  const missing = Array.from({ length: expected }, (_, i) => new Date(Date.parse(r.from) + i * 86_400_000).toISOString().slice(0, 10)).filter((d) => !have.has(d));
  return {
    restaurant: name,
    period: PERIOD_LABEL[period],
    label: r.name,
    from: r.from,
    to: r.to,
    currency: "USD",
    totals: sums(lines),
    outlets: by(lines, "outlet").map(([outlet, l]) => ({ outlet, ...sums(l), byChannel: by(l, "channel").map(([channel, c]) => ({ channel, ...sums(c) })) })).sort((a, b) => b.gross - a.gross),
    channels: by(lines, "channel").map(([channel, l]) => ({ channel, ...sums(l) })).sort((a, b) => b.gross - a.gross),
    ...(expected > 1 && { byDay: days.map(([date, l]) => ({ date, day: fmtDay(date), ...sums(l) })) }),
    ...(missing.length && { daysWithNoSales: missing.length > 14 ? `${missing.length} of ${expected} days` : missing.map(fmtDay) }),
    note: "From the sales files uploaded to KoreFi. Net is gross less discounts and refunds. Delivery-app fees and chargebacks aren't in those files.",
  };
}
