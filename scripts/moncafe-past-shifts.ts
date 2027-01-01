// Mon' Cafe's made-up past shifts, for uploading to Google Sheets and connecting as "Past shifts" (Integrations →
// Google Sheets): exports/moncafe/moncafe-past-shifts.csv. The last 8 full weeks, built with the schedule agent's own
// rules from moncafe-staff.csv, then some people are sick or don't turn up and others are asked to cover.
// Run after moncafe-staff.ts: npx tsx --env-file=.env.local scripts/moncafe-past-shifts.ts [YYYY-MM-DD]
import { readFileSync, writeFileSync } from "node:fs";
import { ROLES, timeText } from "../src/lib/moncafe/knowledge";
import { noise } from "../src/lib/moncafe/server/data";
import { getKnowledge } from "../src/lib/moncafe/server/knowledge";
import { buildSchedule, canWork, parseHistory, type Shift } from "../src/lib/moncafe/server/schedule";
import { DAY } from "../src/lib/moncafe/time";
import { DEMO_ORG, withOrg } from "../src/lib/moncafe/server/org";

const WEEKS = 8;
const DIR = "exports/moncafe";
/** How often someone says yes to covering. The staff bots' people match how the bots behave. */
const SAYS_YES: Record<string, number> = { "Nora Kim": 0.9, "Tessa Boyd": 0.45, "Omar Hayes": 0.4, "Leo Grant": 0.1 };
const yesRate = (name: string) => SAYS_YES[name] ?? 0.2 + 0.7 * noise(`${name}|yes`);

async function main() {
  const now = new Date(`${process.argv[2] ?? "2026-12-04"}T12:00:00`);
  const [head, ...body] = readFileSync(`${DIR}/moncafe-staff.csv`, "utf8").trim().split("\n").map((l) => l.split(","));
  const staff = body.map((r) => Object.fromEntries(head.map((c, i) => [c, r[i]])));
  const k = await getKnowledge();

  const all: Shift[] = [];
  const rows = [["Date", "Outlet", "Name", "Role", "From", "To", "What happened", "Covered for"]];
  for (let w = WEEKS; w > 0; w--) {
    const s = buildSchedule(staff, k, { food: { mode: "pct", value: 30 }, staff: { mode: "pct", value: 30 } }, { week: "this", now: new Date(now.getTime() - w * 7 * DAY), before: all.slice(-600) });
    const worked: Shift[] = s.shifts.filter((x) => x.person).map((x) => ({ ...x }));
    all.push(...worked);
    for (const x of [...worked].sort((a, b) => a.date.localeCompare(b.date) || a.outlet.localeCompare(b.outlet) || a.start - b.start)) {
      const who = x.person!;
      const row = (name: string, what: string, coverFor = "") => rows.push([x.date, x.outlet, name, ROLES[x.role], timeText(x.start), timeText(x.end), what, coverFor]);
      const n = who === "Nora Kim" ? 1 : noise(`${x.date}|${who}|absent`);
      // More happens among Hyde Park's baristas, so the people in the demo have a record.
      if (n > (x.outlet === "Hyde Park" && x.role === "barista" ? 0.22 : 0.06)) {
        row(who, "Worked");
        continue;
      }
      row(who, n < 0.012 ? "No-show" : "Sick");
      x.person = null;
      // Managers ask Nora first: the record the demo shows.
      const order = (name: string) => (name === "Nora Kim" ? -1 : noise(`${x.date}|${name}|order`));
      const can = s.people
        .filter((p) => p.outlet === x.outlet && p.name !== who && canWork(p, x, all.filter((t) => t.person === p.name), k.limits))
        .sort((a, b) => order(a.name) - order(b.name));
      for (const p of can) {
        const yes = noise(`${x.date}|${p.name}|answer`) < yesRate(p.name);
        row(p.name, yes ? "Covered" : "Said no to cover", who);
        if (!yes) continue;
        x.person = p.name;
        break;
      }
    }
  }
  const file = `${DIR}/moncafe-past-shifts.csv`;
  writeFileSync(file, rows.map((r) => r.join(",")).join("\n") + "\n");

  // Nobody in two places at once.
  const seen = new Set<string>();
  for (const s of all) if (s.person) {
    const key = `${s.person}|${s.date}`;
    if (seen.has(key)) throw new Error(`Two shifts on one day: ${key}`);
    seen.add(key);
  }
  const rec = parseHistory(rows.slice(1).map((r) => Object.fromEntries(rows[0].map((c, i) => [c, r[i]]))));
  console.log(`${process.cwd()}/${file}\n  ${rows.length - 1} rows, ${rows[1][0]} to ${rows.at(-1)![0]}`);
  for (const p of staff.filter((x) => x.Outlet === "Hyde Park" && x.Role === "Barista")) console.log(`  ${p.Name}`, JSON.stringify(rec[p.Name]));
}
void withOrg(DEMO_ORG, main);
