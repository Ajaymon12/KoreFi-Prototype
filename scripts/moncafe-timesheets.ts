// Mon' Cafe's made-up POS clock-ins as a CSV, to upload to Google Sheets as the "Timesheets" sheet:
// exports/moncafe/moncafe-timesheets.csv. In the product these come from the POS (Square, Toast); until that's
// connected the sheet stands in for it, and the Labor leakage, Labor forecast, Overtime watch and Payroll check agents
// read it (google-sheets → Get Rows, then server/labor). The shifts are the real ones from the Past shifts sheet and the
// schedules the agent built, with clock-in and clock-out times generated from them, and this week's shifts so far.
//
// To refresh the sheet: run this, then in Google Sheets File → Import → Upload → Replace current sheet.
// No need to reconnect it in KoreFi: the agents read it fresh on every run.
// npx tsx --env-file=.env.local scripts/moncafe-timesheets.ts [weeks, default 8]
import { mkdirSync, writeFileSync } from "node:fs";
import { ROLES, timeText } from "../src/lib/moncafe/knowledge";
import { getTimesheets } from "../src/lib/moncafe/server/labor";
import { DEMO_ORG, withOrg } from "../src/lib/moncafe/server/org";

export const csv = (rows: (string | number)[][]) => rows.map((r) => r.map((c) => (/[",]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c)).join(",")).join("\n") + "\n";

async function main() {
  const t = await getTimesheets(Number(process.argv[2]) || 8, new Date(), { current: true });
  const head = ["Date", "Outlet", "Name", "Role", "Shift from", "Shift to", "Clock in", "Clock out", "Meal break (min)", "Paid hours", "Pay per hour", "Stayed on for"];
  const rows = t.rows.map((r) => [r.date, r.outlet, r.name, ROLES[r.role], timeText(r.from), timeText(r.to), timeText(r.clockIn), timeText(r.clockOut), r.breakMin, r.paidHours, r.pay, r.stayedFor ?? ""]);
  mkdirSync("exports/moncafe", { recursive: true });
  const file = "exports/moncafe/moncafe-timesheets.csv";
  writeFileSync(file, csv([head, ...rows]));
  console.log(`${file}: ${t.label} and this week so far (through ${rows.at(-1)?.[0] ?? "–"}), ${rows.length} shifts, ${t.people} people`);
}
if (process.argv[1]?.endsWith("moncafe-timesheets.ts")) void withOrg(DEMO_ORG, main);
