// The stock count's own Google Sheet: a tab for each outlet with its latest count, and one with the last order a manager
// approved at each. An outlet's tab is rewritten from the saved stock whenever its count is shared or its order approved,
// so a write that failed is made up by its next one. Server only.
//
// .env.local:
//   MONCAFE_COUNT_SHEET   the sheet's link. The Google account behind MONCAFE_SHEETS_WEBHOOK (server/sheets) must be able to edit it.
import { money, priceOf } from "../orderMessage";
import { fmtNum, sizeText, unitName } from "../inventory";
import { COUNT_ITEMS } from "../stockList";
import type { OutletStock } from "../stock";
import { tzOr } from "../time";
import { getKnowledge } from "./knowledge";
import { sheetWriterConfigured, writeSheetTabs, type TabWrite } from "./sheets";
import { priced, stockNow } from "./stock";

/** Below the phone's own wait for sharing (30 seconds). */
const WAIT = 15_000;
/** `off`: no sheet is set. */
export type SheetResult = "updated" | "failed" | "off";

const timeIn = (tz: string) => (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: tz, month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).replace(/\u202f/g, " ");
const byOutlet = (stocks: OutletStock[]) => [...stocks].sort((a, b) => a.outlet.localeCompare(b.outlet));

const itemOf = (name: string) => COUNT_ITEMS.find((i) => i.name === name);
/** What one of it is: "Unit of 1000 g, case of 12". */
export function describe(name: string): string {
  const i = itemOf(name);
  if (!i) return "";
  const unit = unitName(i, 1);
  return [`${unit.charAt(0).toUpperCase()}${unit.slice(1)}${sizeText(i) ? ` of ${sizeText(i)}` : ""}`, ...(i.pack > 1 ? [`case of ${i.pack}`] : [])].join(", ");
}

/** `Amount`: what the counted stock is worth. The outlet's name is the tab's. The blank row keeps the title out of a filter put on the table. */
export function countTab(s: OutletStock, tz: string): TabWrite {
  const when = timeIn(tz);
  const rows: TabWrite["rows"] = [[`${s.outlet}, counted by ${s.by} on ${when(s.at)}`], [], ["Place", "Item", "Description", "Count", "Unit", "Amount", "Counted by", "Counted on"]];
  const places = [...new Set(s.items.map((i) => i.place))];
  for (const place of places)
    for (const i of s.items.filter((x) => x.place === place)) {
      // A number kept from an earlier count: who gave it isn't saved.
      const by = i.at === s.at ? s.by : "";
      const count = i.count == null ? (i.na ? "Not today" : "Not counted") : Number.isInteger(i.count) ? i.count : Number(fmtNum(i.count).replace(/,/g, ""));
      const price = priceOf(i);
      const worth = i.count == null || price == null ? "" : money((price / (itemOf(i.name)?.pack || 1)) * i.count);
      rows.push([place, i.name, describe(i.name), count, i.count === 1 ? i.unit : i.units, worth, by, i.at ? when(i.at) : ""]);
    }
  return { tab: s.outlet, rows, title: [0], header: [2], widths: [120, 200, 220, 90, 90, 100, 140, 180] };
}

export function approvalsTab(stocks: OutletStock[], tz: string): TabWrite {
  const when = timeIn(tz);
  const rows: TabWrite["rows"] = [["Outlet", "Item", "Description", "Count", "Minimum", "Approved order", "Price each", "Amount", "Supplier", "Approved by", "Approved on"]];
  for (const { outlet, order } of byOutlet(stocks)) {
    if (!order) continue;
    let total = 0;
    for (const l of order.lines) {
      const price = priceOf(l);
      total += (price ?? 0) * l.cases;
      rows.push([outlet, l.name, describe(l.name), l.count, l.low ?? "", l.amount, price == null ? "" : money(price), price == null ? "" : money(price * l.cases), l.supplier, order.by, when(order.at)]);
    }
    rows.push([outlet, "Order total", "", "", "", "", "", money(total), "", "", ""]);
  }
  return { tab: "Manager approvals", index: 1, rows, header: [0], widths: [150, 200, 220, 90, 90, 130, 160, 140, 150, 140, 180] };
}

/** Writes this outlet's tab and the approvals. Never throws: what changed is saved already, with or without the sheet. */
export async function updateCountSheet(outlet: string): Promise<SheetResult> {
  const sheet = process.env.MONCAFE_COUNT_SHEET?.trim();
  if (!sheet || !sheetWriterConfigured()) return "off";
  try {
    const tz = tzOr((await getKnowledge().catch(() => null))?.timezone);
    const stocks = await priced(await stockNow([]));
    await writeSheetTabs(sheet, [approvalsTab(stocks, tz), ...stocks.filter((s) => s.outlet === outlet).map((s) => countTab(s, tz))], AbortSignal.timeout(WAIT));
    return "updated";
  } catch (e) {
    console.error("[count sheet]", (e as Error).message);
    return "failed";
  }
}
