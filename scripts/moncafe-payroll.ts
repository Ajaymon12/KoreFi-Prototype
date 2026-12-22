// Mon' Cafe's made-up payroll as a CSV, to upload to Google Sheets as the "Payroll" sheet:
// exports/moncafe/moncafe-payroll.csv. In the product pay comes from the payroll provider (Gusto, ADP); until that's
// connected the sheet stands in for it, and the Payroll check agent reads it against the Timesheets sheet.
//
// One row per person per week, built from the same clock-ins as scripts/moncafe-timesheets.ts, overtime at time and a
// half. The latest week has the problems payroll really has, planted the same every time:
//   - one outlet rounds every shift up to the quarter hour
//   - one person is paid 3 hours more than they clocked
//   - one person who left is still paid, with no clock-ins
//   - one person is paid $1.50 an hour more than their role's pay
//   - one person who clocked in is missing from payroll
// npx tsx --env-file=.env.local scripts/moncafe-payroll.ts [weeks, default 4]
import { mkdirSync, writeFileSync } from "node:fs";
import { getKnowledge } from "../src/lib/moncafe/server/knowledge";
import { noise } from "../src/lib/moncafe/server/data";
import { getTimesheets } from "../src/lib/moncafe/server/labor";
import { csv } from "./moncafe-timesheets";
import { DEMO_ORG, withOrg } from "../src/lib/moncafe/server/org";

const monday = (iso: string) => {
  const t = Date.parse(`${iso}T00:00:00Z`);
  return new Date(t - ((new Date(t).getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10);
};
const r2 = (n: number) => Math.round(n * 100) / 100;

async function main() {
  const [t, k] = await Promise.all([getTimesheets(Number(process.argv[2]) || 4), getKnowledge()]);
  const weeks = [...new Set(t.rows.map((r) => monday(r.date)))].sort();
  const latest = weeks.at(-1)!;
  const out: (string | number)[][] = [["Week starting", "Name", "Outlet", "Hours paid", "Pay per hour", "Gross pay"]];
  const pick = <T>(xs: T[], seed: string) => [...xs].sort((a, b) => noise(`${seed}|${String(a)}`) - noise(`${seed}|${String(b)}`))[0];
  const latestNames = [...new Set(t.rows.filter((r) => monday(r.date) === latest).map((r) => r.name))];
  const rounding = pick(k.outlets.map((o) => o.name), "payroll|rounding");
  const [padded, wrongRate, missing] = [pick(latestNames, "payroll|padded"), pick(latestNames, "payroll|rate"), pick(latestNames, "payroll|missing")];
  const planted: string[] = [];
  for (const week of weeks) {
    const rows = t.rows.filter((r) => monday(r.date) === week);
    for (const name of [...new Set(rows.map((r) => r.name))].sort()) {
      const theirs = rows.filter((r) => r.name === name);
      const outlet = theirs[0].outlet;
      const now = week === latest;
      if (now && name === missing && name !== padded && name !== wrongRate) {
        planted.push(`${name} missing from payroll`);
        continue;
      }
      let hours = theirs.reduce((n, r) => n + (now && r.outlet === rounding ? Math.ceil(r.paidHours * 4) / 4 : r.paidHours), 0);
      if (now && name === padded) hours += 3;
      const rate = theirs[0].pay + (now && name === wrongRate ? 1.5 : 0);
      hours = r2(hours);
      out.push([week, name, outlet, hours, rate.toFixed(2), (hours * rate + Math.max(0, hours - k.limits.maxHours) * rate * 0.5).toFixed(2)]);
    }
  }
  const ghost = { name: "Casey Lindqvist", outlet: rounding, hours: 18 };
  out.push([latest, ghost.name, ghost.outlet, ghost.hours, k.pay.barista.toFixed(2), (ghost.hours * k.pay.barista).toFixed(2)]);
  planted.push(`${rounding} rounds shifts up to the quarter hour`, `${padded} paid 3 hours extra`, `${ghost.name} paid with no clock-ins`, `${wrongRate} paid $1.50/h over their role's pay`);
  mkdirSync("exports/moncafe", { recursive: true });
  const file = "exports/moncafe/moncafe-payroll.csv";
  writeFileSync(file, csv(out));
  console.log(`${file}: ${weeks.length} weeks, ${out.length - 1} rows. Planted in the week of ${latest}:\n- ${planted.join("\n- ")}`);
}
void withOrg(DEMO_ORG, main);
