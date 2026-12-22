// The restaurant's uploaded sales. Kept as mc_connections rows of the org, one per month (piece "sales-month", named
// "2026-12"), so no new table is needed. A line is one day, outlet and channel; uploading it again replaces it.
// Server only.
import { randomUUID } from "node:crypto";
import { db } from "./db";
import { FileError } from "./files";
import { getKnowledge } from "./knowledge";
import { currentOrg, isDemoOrg } from "./org";
import { SALES_PIECE } from "./people";
import { AMOUNTS, lineKey, readSales, type SalesLine } from "./salesFile";
import type { SalesPreview, SalesSummary, SalesTotals } from "../sales";

/** `v` changes on every save, so two saves at once can't undo each other. */
type MonthRow = { id: string; name: string; meta: { v: string; lines: SalesLine[] } };
const months = (more: Record<string, string> = {}) => db.select<MonthRow>("mc_connections", { piece: `eq.${SALES_PIECE}`, order: "name.asc,created_at.asc", ...more });
const byKey = (lines: SalesLine[]) => new Map(lines.map((l) => [lineKey(l), l]));

/** Every line, or those between two days. */
export async function salesLines(from = "", to = "9999"): Promise<SalesLine[]> {
  // By key, so a month that was somehow saved twice still counts once.
  return [...byKey((await months()).flatMap((m) => m.meta.lines)).values()].filter((l) => l.date >= from && l.date <= to).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

const cents = (n: number) => Math.round(n * 100) / 100;
function grossBy(lines: SalesLine[], f: "outlet" | "channel") {
  const out = new Map<string, number>();
  for (const l of lines) out.set(l[f], (out.get(l[f]) ?? 0) + l.gross);
  return [...out].map(([name, gross]) => ({ name, gross: cents(gross) })).sort((a, b) => b.gross - a.gross);
}

function summarise(lines: SalesLine[]): SalesSummary | null {
  if (!lines.length) return null;
  const days = [...new Set(lines.map((l) => l.date))].sort();
  const totals = Object.fromEntries(AMOUNTS.map((f) => [f, cents(lines.reduce((n, l) => n + l[f], 0))])) as SalesTotals;
  const perDay = new Map<string, number>();
  for (const l of lines) perDay.set(l.date, (perDay.get(l.date) ?? 0) + l.gross);
  const [date, gross] = [...perDay].reduce((a, b) => (b[1] > a[1] ? b : a));
  return { days: days.length, from: days[0], to: days.at(-1)!, best: { date, gross: cents(gross) }, outlets: grossBy(lines, "outlet"), channels: grossBy(lines, "channel"), totals };
}

export const salesSummary = async () => summarise(await salesLines());

const SHOWN = 20;
/** Today anywhere on earth: a file sent from ahead of the server's clock isn't in the future. */
const latestToday = () => new Date(Date.now() + 14 * 60 * 60_000).toISOString().slice(0, 10);

/** Reads a file and says what's in it; `save` keeps it too. */
export async function takeSales(bytes: Uint8Array, name: string, save: boolean): Promise<SalesPreview> {
  if (isDemoOrg()) throw new FileError("Mon' Cafe is the demo, and its sales come from its own sheets. Sign in to another restaurant to upload sales.");
  const before = await salesLines();
  // Outlets already on KoreFi: the ones typed in setup, and those in earlier files.
  const known = [...new Map([...before.map((l) => l.outlet), ...(await getKnowledge()).outlets.map((o) => o.name)].map((o) => [o.toLowerCase(), o])).values()];
  const { lines, read, notes, problems } = readSales(bytes, name, { home: known.length === 1 ? known[0] : currentOrg().name, known, today: latestToday() });
  if (save) {
    if (!lines.length) throw new FileError("There are no sales in that file to save.");
    await keep(lines);
  }
  const summary = summarise(lines);
  if (summary && known.length) summary.outlets = summary.outlets.map((o) => ({ ...o, isNew: !known.includes(o.name) }));
  const had = byKey(before);
  return { summary, read, replaces: lines.filter((l) => had.has(lineKey(l))).length, notes, problems: problems.slice(0, SHOWN), problemCount: problems.length };
}

async function keep(lines: SalesLine[]): Promise<void> {
  const byMonth = new Map<string, SalesLine[]>();
  for (const l of lines) byMonth.set(l.date.slice(0, 7), [...(byMonth.get(l.date.slice(0, 7)) ?? []), l]);
  // A failure part way leaves whole months; sending the file again finishes it.
  for (const [month, mine] of byMonth) await keepMonth(month, mine);
}

async function keepMonth(month: string, mine: SalesLine[]): Promise<void> {
  for (let tries = 0; tries < 4; tries++) {
    const [old] = await months({ name: `eq.${month}` });
    const meta = { v: randomUUID(), lines: [...new Map([...byKey(old?.meta.lines ?? []), ...byKey(mine)]).values()] };
    if (!old) return void (await db.insert("mc_connections", { piece: SALES_PIECE, name: month, secret: "", meta }));
    if ((await db.updateWhere("mc_connections", { id: `eq.${old.id}`, "meta->>v": `eq.${old.meta.v}` }, { meta })).length) return;
  }
  throw new FileError("Someone else is saving sales right now. Try again in a moment.");
}

/** Removes every uploaded sale. */
export async function clearSales(): Promise<void> {
  for (const m of await months({ select: "id" })) await db.remove("mc_connections", m.id);
}
