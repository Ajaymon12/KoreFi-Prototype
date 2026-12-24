// The stock count's own Google Sheet: a tab for each outlet with its latest count, and one with the last order a manager
// approved at each. An outlet's tab is rewritten from the saved stock whenever its count is shared or its order approved,
// so a write that failed is made up by its next one. Server only.
//
// .env.local:
//   MONCAFE_COUNT_SHEET   the sheet's link. The Google account behind MONCAFE_SHEETS_WEBHOOK (server/sheets) must be able to edit it.
import { fmtNum } from "../inventory";
import type { OutletStock } from "../stock";
import { tzOr } from "../time";
import { getKnowledge } from "./knowledge";
import { sheetWriterConfigured, writeSheetTabs, type TabWrite } from "./sheets";
import { stockNow } from "./stock";

/** Below the phone's own wait for sharing (30 seconds). */
const WAIT = 15_000;
/** `off`: no sheet is set. */
export type SheetResult = "updated" | "failed" | "off";

const timeIn = (tz: string) => (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: tz, month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).replace(/\u202f/g, " ");
const byOutlet = (stocks: OutletStock[]) => [...stocks].sort((a, b) => a.outlet.localeCompare(b.outlet));

/** The outlet's name is the tab's. The blank row keeps the title out of a filter put on the table. */
export function countTab(s: OutletStock, tz: string): TabWrite {
  const when = timeIn(tz);
  const rows: TabWrite["rows"] = [[`${s.outlet}, counted by ${s.by} on ${when(s.at)}`], [], ["Place", "Item", "Count", "Unit", "Counted by", "Counted on"]];
  const places = [...new Set(s.items.map((i) => i.place))];
  for (const place of places)
    for (const i of s.items.filter((x) => x.place === place)) {
      // A number kept from an earlier count: who gave it isn't saved.
      const by = i.at === s.at ? s.by : "";
      const count = i.count == null ? (i.na ? "Not today" : "Not counted") : Number.isInteger(i.count) ? i.count : Number(fmtNum(i.count).replace(/,/g, ""));
      rows.push([place, i.name, count, i.count === 1 ? i.unit : i.units, by, i.at ? when(i.at) : ""]);
    }
  return { tab: s.outlet, rows, title: [0], header: [2], widths: [120, 200, 90, 90, 140, 180] };
}

export function approvalsTab(stocks: OutletStock[], tz: string): TabWrite {
  const when = timeIn(tz);
  const rows: TabWrite["rows"] = [["Outlet", "Item", "Count", "Minimum", "Approved order", "Supplier", "Approved by", "Approved on"]];
  for (const { outlet, order } of byOutlet(stocks)) for (const l of order?.lines ?? []) rows.push([outlet, l.name, l.count, l.low ?? "", l.amount, l.supplier, order!.by, when(order!.at)]);
  return { tab: "Manager approvals", index: 1, rows, header: [0], widths: [150, 200, 90, 90, 130, 150, 140, 180] };
}

/** Writes this outlet's tab and the approvals. Never throws: what changed is saved already, with or without the sheet. */
export async function updateCountSheet(outlet: string): Promise<SheetResult> {
  const sheet = process.env.MONCAFE_COUNT_SHEET?.trim();
  if (!sheet || !sheetWriterConfigured()) return "off";
  try {
    const tz = tzOr((await getKnowledge().catch(() => null))?.timezone);
    const stocks = await stockNow([]);
    await writeSheetTabs(sheet, [approvalsTab(stocks, tz), ...stocks.filter((s) => s.outlet === outlet).map((s) => countTab(s, tz))], AbortSignal.timeout(WAIT));
    return "updated";
  } catch (e) {
    console.error("[count sheet]", (e as Error).message);
    return "failed";
  }
}
