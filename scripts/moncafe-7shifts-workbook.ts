// One Excel workbook for the Schedule agent 2 demo, built from real 7shifts schedule exports (Odd One Out Tea) in
// exports/7shifts/. The first sheet, Staff, is the file the agent asks for in chat (it reads only the first sheet);
// the others show where each value came from.
//
// The 7shifts staff go into Mon' Cafe's Hyde Park, where the demo's Telegram bots (Nora, Tessa, Omar, Leo) work; the
// other outlets keep their staff from exports/moncafe/moncafe-staff.csv, so every outlet still gets a schedule.
// 7shifts roles: Shift Lead → Shift lead, Tearista → Barista, BOH Production → Kitchen.
// Shift times: Odd One Out is open 10:30 AM–10:30 PM, Mon' Cafe 6:30 AM–7 PM with a 2 PM changeover, so a shift that
// starts before 2 PM counts as a morning and one from 2 PM on as an afternoon.
//
// npx tsx --env-file=.env.local scripts/moncafe-7shifts-workbook.ts  →  exports/moncafe/moncafe-staff-7shifts.xlsx
import { readdirSync, readFileSync } from "node:fs";
import * as XLSX from "xlsx";
import { DEMO_STAFF } from "../src/lib/moncafe/demoStaff";
import { getKnowledge } from "../src/lib/moncafe/server/knowledge";
import { rowsFromFile } from "../src/lib/moncafe/server/files";
import { parseCsv } from "../src/lib/moncafe/server/sheets";
import { parseStaff } from "../src/lib/moncafe/server/schedule";
import { DEMO_ORG, withOrg } from "../src/lib/moncafe/server/org";

const DIR = "exports/7shifts";
const OUTLET = "Hyde Park";
const OUT = "exports/moncafe/moncafe-staff-7shifts.xlsx";
const ROLE: Record<string, string> = { "shift lead": "Shift lead", tearista: "Barista", "boh production": "Kitchen" };
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** "10:30am" → minutes after midnight. */
const minutes = (t: string) => {
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i.exec(t.trim());
  if (!m) throw new Error(`Can't read the time "${t}"`);
  return ((Number(m[1]) % 12) + (m[3].toLowerCase() === "pm" ? 12 : 0)) * 60 + Number(m[2] ?? 0);
};
/** A CSV's rows, keyed by the header row. */
const table = (text: string): Record<string, string>[] => {
  const [head, ...rows] = parseCsv(text);
  return rows.filter((r) => r.some((c) => c.trim())).map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ""])));
};
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

type Shift = { week: string; date: string; day: number; name: string; time: string; role7: string; role: string; start: number; end: number; band: "Morning" | "Afternoon" };
type Week = { week: string; hours: Record<string, number> };

function read(): { shifts: Shift[]; weeks: Week[]; names: string[] } {
  const shifts: Shift[] = [];
  const weeks: Week[] = [];
  const names = new Set<string>();
  for (const f of readdirSync(DIR).filter((x) => /_Schedule_\d{4}-\d{2}-\d{2}\.csv$/.test(x)).sort()) {
    const week = /(\d{4}-\d{2}-\d{2})/.exec(f)![1];
    const rows = table(readFileSync(`${DIR}/${f}`, "utf8"));
    const hours: Record<string, number> = {};
    for (const r of rows) {
      const name = r.Name.trim();
      names.add(name);
      hours[name] = Number(r["Payable Hours"]) || 0;
      DAYS.forEach((d, i) => {
        const cell = (r[d] ?? "").trim();
        if (!cell) return;
        // "11am - 5pm (Shift Lead)"; a few have no role.
        const m = /^(.+?)\s*-\s*(.+?)(?:\s*\((.+)\))?$/.exec(cell);
        if (!m) throw new Error(`${f}, ${name}, ${d}: can't read "${cell}"`);
        const start = minutes(m[1]);
        const role7 = m[3]?.trim() ?? "";
        shifts.push({ week, date: addDays(week, i), day: i, name, time: `${m[1]} - ${m[2]}`, role7, role: ROLE[role7.toLowerCase()] ?? "", start, end: minutes(m[2]), band: start < 14 * 60 ? "Morning" : "Afternoon" });
      });
    }
    weeks.push({ week, hours });
  }
  return { shifts, weeks, names: [...names] };
}

/** "Mon, Tue, Sat" from day numbers (0 = Monday), or "All". */
const daysText = (days: number[]) => (days.length === 7 ? "All" : days.sort((a, b) => a - b).map((d) => SHORT[d]).join(", "));

// ───────── 7shifts availability ─────────

const AVAILABILITY = `${DIR}/Odd_One_Out_Tea_Availability.csv`;
type Span = [number, number];
/** One 7shifts cell, as the times they can work: "Available", "Available 10:00 AM - 5:00 PM", "Not available", "Not available 6:00 PM - 10:30 PM". */
function spans(cell: string): Span[] {
  const t = cell.trim();
  const m = /^(Not available|Available)\s*(?:(\d{1,2}:\d{2}\s*[AP]M)\s*-\s*(\d{1,2}:\d{2}\s*[AP]M))?$/i.exec(t);
  if (!m) throw new Error(`Can't read the availability "${cell}"`);
  const yes = /^available/i.test(m[1]);
  if (!m[2]) return yes ? [[0, 1440]] : [];
  const a = minutes(m[2].replace(/\s+/g, "").toLowerCase());
  const b = minutes(m[3].replace(/\s+/g, "").toLowerCase()) || 1440; // 12:00 AM at the end means midnight
  return yes ? [[a, b]] : [[0, a], [b, 1440]].filter(([x, y]) => y > x) as Span[];
}
/** Odd One Out's day shifts (10:30 AM–5 PM) and evening shifts (5–10:30 PM): free for one if at least 3.5 hours of it are. */
const DAY_BAND: Span = [630, 1020];
const EVENING_BAND: Span = [1020, 1350];
const fits = (free: Span[], band: Span) => free.some(([a, b]) => Math.min(b, band[1]) - Math.max(a, band[0]) >= 210);
/** Mon' Cafe's hours for a day: a 7shifts day shift is a morning (6 AM–2 PM), an evening shift an afternoon (2–8 PM). */
const cafeHours = (free: Span[]) => {
  const day = fits(free, DAY_BAND);
  const eve = fits(free, EVENING_BAND);
  return day && eve ? "6 AM–8 PM" : day ? "6 AM–2 PM" : eve ? "2 PM–8 PM" : "";
};

type AvailRow = { name: string; type: string; week: string; days: string[] };
const readAvailability = (): AvailRow[] => table(readFileSync(AVAILABILITY, "utf8")).map((r) => ({ name: r.Name, type: r.Type, week: r["Week of"], days: DAYS.map((d) => r[d]) }));
/** Someone's 7shifts availability for a week: Temporary wins over Recurring; nothing set means available any time. */
function availabilityFor(rows: AvailRow[], name: string, week: string): { type: string; days: string[] } {
  const r = rows.find((x) => x.name === name && x.type === "Temporary" && x.week === week) ?? rows.find((x) => x.name === name && x.type === "Recurring");
  return r ? { type: r.type, days: r.days } : { type: "None set (available any time)", days: DAYS.map(() => "Available") };
}

async function main() {
  const { shifts, weeks, names } = read();
  const avail = readAvailability();
  // The week the agent builds: the week after this one, unless given ("2026-12-21").
  const week = process.argv[2] ?? addDays(new Date(Date.now() - ((new Date().getDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10), 7);
  const worked = names.filter((n) => shifts.some((s) => s.name === n));
  const never = names.filter((n) => !worked.includes(n));

  // Staff: one row per person who worked at least once, free when 7shifts says they are that week.
  const skipped: string[] = [];
  const odd = worked.flatMap((name, i) => {
    const theirs = shifts.filter((s) => s.name === name);
    const count = (role: string) => theirs.filter((s) => s.role === role).length;
    // Their most common role; on a tie, the more senior one.
    const role = ["Shift lead", "Kitchen", "Barista"].sort((a, b) => count(b) - count(a))[0];
    const most = Math.max(...weeks.map((w) => w.hours[name] ?? 0));
    const perDay = availabilityFor(avail, name, week).days.map((c) => cafeHours(spans(c)));
    const open = perDay.flatMap((h, d) => (h ? [d] : []));
    if (!open.length) {
      skipped.push(name);
      return [];
    }
    return [{
      Name: name,
      Outlet: OUTLET,
      Role: role,
      Days: daysText(open),
      From: perDay.some((h) => h.startsWith("6 AM")) ? "6 AM" : "2 PM",
      To: perDay.some((h) => h.endsWith("8 PM")) ? "8 PM" : "2 PM",
      "Max hours": Math.min(40, Math.max(10, Math.ceil(most / 5) * 5)),
      "Second job": "",
      Phone: `(312) 555-02${String(i + 1).padStart(2, "0")}`,
      ...Object.fromEntries(SHORT.map((d, j) => [d, perDay[j]])),
    }];
  });
  const bots: string[] = DEMO_STAFF.map((d) => d.name);
  const base = table(readFileSync("exports/moncafe/moncafe-staff.csv", "utf8"));
  // Hyde Park keeps only the demo's bots; everyone else there is replaced by the 7shifts staff.
  const staff = [...base.filter((r) => r.Outlet !== OUTLET || bots.includes(r.Name)), ...odd];

  // Every 7shifts shift, as it was, and what it became.
  const schedule = shifts.map((s) => ({ "Week of": s.week, Date: s.date, Day: SHORT[s.day], Name: s.name, "7shifts time": s.time, "7shifts role": s.role7 || "(none)", "Mon' Cafe role": s.role || "(none)", "Mon' Cafe shift": s.band }));

  // Availability, day by day, for the weeks the PDFs cover: what 7shifts says, and the Mon' Cafe hours it became.
  const availWeeks = ["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"];
  const availability = availWeeks.flatMap((w) =>
    worked.flatMap((name) => {
      const a = availabilityFor(avail, name, w);
      return DAYS.map((d, j) => ({ "Week of": w, Date: addDays(w, j), Day: SHORT[j], Name: name, "7shifts type": a.type, "7shifts says": a.days[j] || "", "Mon' Cafe hours": cafeHours(spans(a.days[j] || "Not available")) || "Off" }));
    }),
  );

  const about = [
    ["Schedule agent 2 demo staff, from 7shifts"],
    [""],
    ["Upload this file in the KoreFi chat when the Schedule agent asks for your staff. It reads only the first sheet, Staff."],
    [`The Staff sheet's availability is for the week of ${week}, the week the agent builds. For another week, run the script again with its Monday.`],
    [""],
    ["Where it came from", `7shifts schedule exports for Odd One Out Tea, weeks of ${weeks.map((w) => w.week).join(", ")}, and 7shifts availability for the weeks of ${availWeeks.join(", ")}.`],
    ["Outlet", `The 7shifts staff work at ${OUTLET}, with the demo's Telegram bots (${bots.join(", ")}). The other outlets keep Mon' Cafe's own staff.`],
    ["Roles", "Shift Lead → Shift lead, Tearista → Barista, BOH Production → Kitchen. People who work more than one role get their most common one."],
    ["Mon … Sun", "Each day's hours from 7shifts availability. A Temporary entry for the week wins over Recurring; with nothing set, 7shifts counts them as available any time."],
    ["Hours", "Odd One Out opens 10:30 AM to 10:30 PM, Mon' Cafe 6:30 AM to 7 PM. Free for most of a day shift (10:30 AM–5 PM) → a morning (6 AM–2 PM); free for most of an evening shift (5–10:30 PM) → an afternoon (2–8 PM)."],
    ["Days, From, To", "Summaries of the Mon … Sun columns."],
    ["Max hours", "Their busiest week's payable hours, rounded up to the next 5 (at least 10, at most 40)."],
    ["Phone", "Demo numbers. MONCAFE_CALL_TO makes every call ring one phone."],
    ["Left out", `${never.join(", ")}: no shifts in any of the four weeks.${skipped.length ? ` ${skipped.join(", ")}: not available at all that week.` : ""}`],
    ["Not exported", "Time off and Shift Pool. Staff ask for days off in Telegram; the agent makes open shifts itself when someone says no."],
  ];

  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(staff), "Staff");
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(availability), "7shifts availability");
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(schedule), "7shifts schedule");
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(about), "About");
  XLSX.writeFile(book, OUT);

  // Read back the way the agent reads an upload, and checked the way it checks it.
  const k = await getKnowledge();
  const back = rowsFromFile(new Uint8Array(readFileSync(OUT)), OUT);
  const { people, problems } = parseStaff(back, k.outlets.map((o) => o.name));
  if (problems.length) throw new Error(`The Staff sheet has problems:\n${problems.join("\n")}`);
  const hp = people.filter((p) => p.outlet === OUTLET);
  console.log(`${OUT}: week of ${week}. ${people.length} staff (${hp.length} at ${OUTLET}: ${odd.length} from 7shifts + ${hp.length - odd.length} demo bots). Left out: ${[...never, ...skipped].join(", ")}.`);
  console.table(odd.map((o) => ({ Name: o.Name, Role: o.Role, ...Object.fromEntries(SHORT.map((d) => [d, (o as Record<string, unknown>)[d] || "–"])) })));
}
void withOrg(DEMO_ORG, main);
