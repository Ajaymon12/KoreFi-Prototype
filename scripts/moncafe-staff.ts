// Mon' Cafe's made-up staff list, for uploading to Google Sheets and connecting as "Staff" (Integrations → Google
// Sheets): exports/moncafe/moncafe-staff.csv. 13 people per outlet. Never put real employees in it: the sheet is
// readable by anyone with its link.  Run: npx tsx scripts/moncafe-staff.ts
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROLES, type RoleId } from "../src/lib/moncafe/knowledge";
import { MONCAFE_STORES } from "../src/lib/moncafe/outlets";

const FIRST = "Ada Ben Cleo Dean Ella Finn Gia Hugo Iris Jude Kira Luca Maya Noel Opal Paul Quinn Rosa Seth Tara Uma Vince Wren Xena Yara Zane Amir Bea Cole Dina Evan Faye Gabe Hana Ivan Joy Kofi Lena Milo Nina".split(" ");
const LAST = "Ames Bauer Cruz Diaz Ellis Ford Gray Hale Ito Jones Khan Lowe Moss Nash Ortiz Park Reyes Shaw Todd Usman Vega Webb York".split(" ");

// Shift leads, baristas, kitchen. Students and parents can't work every day or every hour.
const TEAM: [RoleId, string, string, string, number][] = [
  ["lead", "All", "6 AM", "8 PM", 40],
  ["lead", "All", "6 AM", "8 PM", 40],
  ["lead", "Mon–Sat", "6 AM", "8 PM", 40],
  ["lead", "Thu–Mon", "6 AM", "8 PM", 32],
  ["barista", "All", "6 AM", "8 PM", 40],
  ["barista", "Mon–Sat", "6 AM", "3 PM", 40],
  ["barista", "All", "6 AM", "8 PM", 32],
  ["barista", "All", "6 AM", "8 PM", 32],
  ["barista", "All", "6 AM", "8 PM", 32],
  ["barista", "Fri–Sun", "6 AM", "8 PM", 15],
  ["barista", "All", "6 AM", "8 PM", 32],
  ["kitchen", "Mon–Fri", "6 AM", "3 PM", 40],
  ["kitchen", "Thu–Mon", "6 AM", "3 PM", 30],
];
// The bots' people (lib/moncafe/demoStaff), baristas at Hyde Park. Nora has room to cover.
const HYDE_PARK: Record<number, string> = { 4: "Nora Kim", 6: "Tessa Boyd", 8: "Omar Hayes", 9: "Leo Grant" };

const rows = [["Name", "Outlet", "Role", "Days", "From", "To", "Max hours", "Second job", "Phone"]];
let n = 0;
for (const { name: outlet } of MONCAFE_STORES)
  TEAM.forEach(([role, days, from, to, max], i) => {
    const person = (outlet === "Hyde Park" && HYDE_PARK[i]) || `${FIRST[n % FIRST.length]} ${LAST[(n * 7 + Math.floor(n / FIRST.length)) % LAST.length]}`;
    n++;
    // About 1 in 8 has a second job, so they're never asked to cover, and one Hyde Park barista, so the demo shows them
    // skipped. Never a bot's person: they have to cover in the demo.
    const second = !Object.values(HYDE_PARK).includes(person) && (n % 8 === 3 || (outlet === "Hyde Park" && i === 10)) ? "Yes" : "";
    // Made-up numbers in the 555-01xx range, which is kept for fiction.
    const phone = `(312) 555-01${String(n % 100).padStart(2, "0")}`;
    rows.push([person, outlet, ROLES[role], days, from, to, String(max), second, phone]);
  });
if (new Set(rows.map((r) => r[0])).size !== rows.length) throw new Error("Two people have the same name.");

const dir = join(process.cwd(), "exports", "moncafe");
mkdirSync(dir, { recursive: true });
const file = join(dir, "moncafe-staff.csv");
writeFileSync(file, rows.map((r) => r.map((v) => (/[",]/.test(v) ? `"${v}"` : v)).join(",")).join("\n") + "\n");
console.log(`${file}\n  ${rows.length - 1} people`);
