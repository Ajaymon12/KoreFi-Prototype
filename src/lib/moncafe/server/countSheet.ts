// The stock count's own Google Sheet: a tab for each outlet with its latest count, and one with the order from that same
// count at each: what a manager approved, or what waits for them. An approval of an older count goes when a new one is in. An outlet's tab is rewritten from the saved stock whenever its count is shared or its order approved,
// so a write that failed is made up by its next one. Server only.
//
// .env.local:
//   MONCAFE_COUNT_SHEET   the sheet's link. The Google account behind MONCAFE_SHEETS_WEBHOOK (server/sheets) must be able to edit it.
import { money, priceOf } from "../orderMessage";
import { fmtNum, sizeText, unitName } from "../inventory";
import { COUNT_ITEMS } from "../stockList";
import { casesText, orderLines } from "../managerPractice";
import { orderOf, type OutletStock } from "../stock";
import { tzOr } from "../time";
import { getKnowledge } from "./knowledge";
import { sheetWriterConfigured, writeSheetTabs, type TabWrite } from "./sheets";
import type { StockCount } from "./inventory";
import { priced, stockNow, withCount } from "./stock";

/** Below the phone's own wait for sharing (30 seconds). */
const WAIT = 15_000;
/** `off`: no sheet is set. */
export type SheetResult = "updated" | "failed" | "off";

const timeIn = (tz: string) => (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: tz, month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).replace(/\u202f/g, " ");
/** "Chicago time": the sheet can be read from anywhere. */
const zone = (tz: string) => `${tz.split("/").at(-1)!.replace(/_/g, " ")} time`;
const byOutlet = (stocks: OutletStock[]) => [...stocks].sort((a, b) => a.outlet.localeCompare(b.outlet));

const itemOf = (name: string) => COUNT_ITEMS.find((i) => i.name === name);
/** What one of it is: "Unit of 1000 g, case of 12". */
export function describe(name: string): string {
  const i = itemOf(name);
  if (!i) return "";
  const unit = unitName(i, 1);
  return [`${unit.charAt(0).toUpperCase()}${unit.slice(1)}${sizeText(i) ? ` of ${sizeText(i)}` : ""}`, ...(i.pack > 1 ? [`case of ${i.pack}`] : [])].join(", ");
}

const countHead = (tz: string) => ["Place", "Item", "Description", "Count", "Unit", "Counted by", `Counted on (${zone(tz)})`];
const COUNT_WIDTHS = [120, 200, 220, 90, 90, 140, 210];
/** Only the count: money is for the manager (approvalsTab). The outlet's name is the tab's. The blank row keeps the title out of a filter put on the table. `shared` false: the manager doesn't have it yet. */
export function countTab(s: OutletStock, tz: string, shared = true): TabWrite {
  const when = timeIn(tz);
  const rows: TabWrite["rows"] = [[`${s.outlet}, counted by ${s.by} on ${when(s.at)}, ${zone(tz)}${shared ? "" : ". Not shared with the manager yet"}`], [], countHead(tz)];
  const places = [...new Set(s.items.map((i) => i.place))];
  for (const place of places)
    for (const i of s.items.filter((x) => x.place === place)) {
      // A number kept from an earlier count: who gave it isn't saved.
      const by = i.at === s.at ? s.by : "";
      const count = i.count == null ? (i.na ? "Not today" : "Not counted") : Number.isInteger(i.count) ? i.count : Number(fmtNum(i.count).replace(/,/g, ""));
      rows.push([place, i.name, describe(i.name), count, i.count === 1 ? i.unit : i.units, by, i.at ? when(i.at) : ""]);
    }
  return { tab: s.outlet, rows, title: [0], header: [2], widths: COUNT_WIDTHS };
}

/** `unshared`: the outlet whose count is final but not with the manager yet. */
export function approvalsTab(stocks: OutletStock[], tz: string, unshared = ""): TabWrite {
  const when = timeIn(tz);
  const rows: TabWrite["rows"] = [["Outlet", "Item", "Description", "Count", "Minimum", "Approved order", "Price each", "Amount", "Supplier", "Approved by", `Approved on (${zone(tz)})`]];
  for (const stock of byOutlet(stocks)) {
    const { outlet } = stock;
    const order = orderOf(stock);
    if (!order) {
      const lines = orderLines(stock).filter((l) => l.cases);
      const state = outlet === unshared ? "Not shared with the manager yet" : "Waiting for approval";
      for (const l of lines) rows.push([outlet, l.line.name, describe(l.line.name), l.line.count!, l.line.low ?? "", `${state} (${casesText(l, l.cases)} suggested)`, "", "", l.supplier, "", ""]);
      if (!lines.length) rows.push([outlet, "Nothing is low", "", "", "", "", "", "", "", "", ""]);
      continue;
    }
    let total = 0;
    for (const l of order.lines) {
      const price = priceOf(l);
      total += (price ?? 0) * l.cases;
      rows.push([outlet, l.name, describe(l.name), l.count, l.low ?? "", l.amount, price == null ? "" : money(price), price == null ? "" : money(price * l.cases), l.supplier, order.by, when(order.at)]);
    }
    rows.push([outlet, "Order total", "", "", "", "", "", money(total), "", "", ""]);
  }
  return { tab: "Manager approvals", index: 1, rows, header: [0], widths: [150, 200, 220, 90, 90, 290, 160, 140, 150, 140, 210] };
}

/** Writes this outlet's tab and the approvals. Never throws: what changed is saved already, with or without the sheet. */
export const updateCountSheet = (outlet: string) =>
  write(async (tz) => {
    const stocks = await priced(await stockNow([]));
    return [approvalsTab(stocks, tz), ...stocks.filter((s) => s.outlet === outlet).map((s) => countTab(s, tz))];
  });
/** Before clearStock: these outlets' tabs keep only their headings, and their orders leave the approvals. */
export const emptyCountSheet = (outlets: string[]) =>
  write(async (tz) => {
    const left = await priced((await stockNow([])).filter((s) => !outlets.includes(s.outlet)));
    return [approvalsTab(left, tz), ...outlets.map((o): TabWrite => ({ tab: o, rows: [[`${o}, no count yet`], [], countHead(tz)], title: [0], header: [2], widths: COUNT_WIDTHS }))];
  });
/** A count staff say is final, before it's shared: only the sheet has it, and both tabs say so. */
export const finalCountSheet = (c: StockCount, by: string, now: Date) =>
  write(async (tz) => {
    const all = await stockNow([]);
    const mine = withCount(all.find((s) => s.outlet === c.outlet) ?? null, c, by, now.toISOString());
    return [approvalsTab([...all.filter((s) => s.outlet !== c.outlet), mine], tz, c.outlet), countTab(mine, tz, false)];
  });

async function write(tabs: (tz: string) => Promise<TabWrite[]>): Promise<SheetResult> {
  const sheet = process.env.MONCAFE_COUNT_SHEET?.trim();
  if (!sheet || !sheetWriterConfigured()) return "off";
  try {
    const tz = tzOr((await getKnowledge().catch(() => null))?.timezone);
    await writeSheetTabs(sheet, await tabs(tz), AbortSignal.timeout(WAIT));
    return "updated";
  } catch (e) {
    console.error("[count sheet]", (e as Error).message);
    return "failed";
  }
}
