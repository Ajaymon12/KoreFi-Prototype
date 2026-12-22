// Reads a sales file: the KoreFi template, or a POS's own export with the same kind of columns. Plain code, no AI.
// Server only.
import * as XLSX from "xlsx";
import { FileError } from "./files";
import { parseCsv } from "./sheets";

/** One day's sales at one outlet through one channel. Discounts and refunds are kept as positive amounts. */
export type SalesLine = { date: string; outlet: string; channel: string; orders: number; gross: number; discounts: number; refunds: number; tax: number; tips: number };
export const AMOUNTS = ["orders", "gross", "discounts", "refunds", "tax", "tips"] as const;
export const lineKey = (l: { date: string; outlet: string; channel: string }) => `${l.date}|${l.outlet.toLowerCase()}|${l.channel.toLowerCase()}`;

type Field = "date" | "outlet" | "channel" | (typeof AMOUNTS)[number];
/** The first name of each is the template's. Net sales isn't taken for gross: that would hide the discounts. */
const NAMES: Record<Field, string[]> = {
  date: ["date", "business date", "order date", "sales date", "day", "transaction date"],
  outlet: ["outlet", "location", "location name", "store", "store name", "restaurant", "branch"],
  channel: ["channel", "order source", "source", "sales channel", "platform", "dining option"],
  orders: ["orders", "order count", "number of orders", "total orders", "transactions", "checks"],
  gross: ["gross sales", "gross", "sales", "total sales", "gross amount"],
  discounts: ["discounts", "discount", "discount amount", "discounts and comps"],
  refunds: ["refunds", "refund", "refund amount", "returns"],
  tax: ["tax", "taxes", "sales tax", "tax amount"],
  tips: ["tips", "tip", "tip amount", "gratuity"],
};
const LABEL: Record<(typeof AMOUNTS)[number], string> = { orders: "Orders", gross: "Gross sales", discounts: "Discounts", refunds: "Refunds", tax: "Tax", tips: "Tips" };
const plain = (v: unknown) => String(v ?? "").toLowerCase().replace(/\(.*?\)|[$*:]/g, " ").replace(/&/g, "and").replace(/[_\s]+/g, " ").trim();

const CHANNELS: [RegExp, string][] = [
  [/door ?dash/i, "DoorDash"],
  [/uber/i, "Uber Eats"],
  [/grub ?hub/i, "Grubhub"],
  [/^(in[- ]?store|pos|dine[- ]?in|eat[- ]?in|for here|counter|walk[- ]?in)$/i, "In store"],
  [/^(website|web|online|online ordering)$/i, "Website"],
];
const channelName = (v: string) => (v ? (CHANNELS.find(([re]) => re.test(v))?.[1] ?? v) : "In store");

type Cells = unknown[][];
const MAX_ROWS = 50_000;

function sheetsOf(bytes: Uint8Array, name: string): { cells: Cells; date1904: boolean }[] {
  if (/\.csv$/i.test(name)) return [{ cells: parseCsv(new TextDecoder().decode(bytes).replace(/^﻿/, "")), date1904: false }];
  if (!/\.(xlsx|xlsm|xls)$/i.test(name)) throw new FileError("Upload an Excel or CSV file (.xlsx, .xls or .csv).");
  let book: XLSX.WorkBook;
  try {
    book = XLSX.read(bytes, { type: "array", sheetRows: MAX_ROWS + 30 });
  } catch {
    throw new FileError("That file couldn't be opened. If it has a password, remove it and try again.");
  }
  // Real values, not the text Excel shows: "$1,235" on screen can be 1234.56. Dates come as Excel's day numbers.
  // Blank rows stay, so a row's number here is its number in Excel.
  return book.SheetNames.map((n) => {
    const sheet = book.Sheets[n];
    const first = sheet["!ref"] ? XLSX.utils.decode_range(sheet["!ref"]).s.r : 0;
    const cells = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: "", blankrows: true });
    return { cells: [...Array.from({ length: first }, () => []), ...cells], date1904: !!book.Workbook?.WBProps?.date1904 };
  });
}

/** The row with the column names, which isn't always the first: exports often start with a title and a date range. */
function headerOf(cells: Cells): { at: number; cols: Partial<Record<Field, number>> } | null {
  for (let at = 0; at < Math.min(cells.length, 25); at++) {
    const names = cells[at].map(plain);
    const cols: Partial<Record<Field, number>> = {};
    for (const f of Object.keys(NAMES) as Field[]) {
      const i = NAMES[f].map((n) => names.indexOf(n)).find((x) => x >= 0);
      if (i !== undefined) cols[f] = i;
    }
    if (cols.date !== undefined && cols.gross !== undefined) return { at, cols };
  }
  return null;
}

/** 1234.5, "$1,234.50", "(12.00)" or "-12". Blank is 0; null isn't a number. */
function amount(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v ?? "").trim();
  if (!s || /^[-–—]$/.test(s)) return 0;
  const n = s.replace(/[\s$€£₹,]/g, "").replace(/^\((.*)\)$/, "-$1");
  return /^-?(\d+\.?\d*|\.\d+)$/.test(n) ? Number(n) : null;
}

const iso = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
};
const SLASHED = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?:[ ,T].*)?$/;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function dayOf(v: unknown, dayFirst: boolean, date1904: boolean): string | null {
  if (typeof v === "number") {
    const d = v >= 1 ? XLSX.SSF.parse_date_code(v, { date1904 }) : null;
    return d ? iso(d.y, d.m, d.d) : null;
  }
  const s = String(v ?? "").trim();
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T].*)?$/.exec(s);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = SLASHED.exec(s);
  if (m) return iso(m[3].length === 2 ? 2000 + +m[3] : +m[3], dayFirst ? +m[2] : +m[1], dayFirst ? +m[1] : +m[2]);
  // "Nov 30, 2026", "Mon, November 30 2026" and "30 Nov 2026"
  m = /\b([a-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})\b/i.exec(s);
  if (m && MONTHS.includes(m[1].toLowerCase())) return iso(+m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, +m[2]);
  m = /\b(\d{1,2})[ -]([a-z]{3})[a-z]*[ ,-]+(\d{4})\b/i.exec(s);
  return m && MONTHS.includes(m[2].toLowerCase()) ? iso(+m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]) : null;
}

const cents = (n: number) => Math.round(n * 100) / 100;

/**
 * The file's sales, one line per day, outlet and channel. Rows that can't be read are left out and listed. `home`: the
 * outlet when the file has none. `known`: outlets already on KoreFi, whose spelling wins. `today`: yyyy-mm-dd.
 */
export function readSales(bytes: Uint8Array, name: string, { home, known, today }: { home: string; known: string[]; today: string }) {
  const found = sheetsOf(bytes, name).map((s) => ({ ...s, head: headerOf(s.cells) })).find((s) => s.head);
  if (!found) throw new FileError("KoreFi couldn't find the columns it needs. The file needs a row of column names with at least Date and Gross sales.");
  const { cells, date1904 } = found;
  const { at, cols } = found.head!;
  const body = cells.slice(at + 1);
  if (body.length > MAX_ROWS) throw new FileError(`That file has more than ${MAX_ROWS.toLocaleString("en-US")} rows. Split it into shorter date ranges.`);
  const cell = (r: unknown[], f: Field) => (cols[f] === undefined ? "" : r[cols[f]!]);

  // 11/12/2026 could be either way round, so the whole file decides: a 13 or more can only be a day.
  const slashed = body.map((r) => SLASHED.exec(String(cell(r, "date")).trim())).filter((m) => !!m);
  const dayFirst = slashed.some((m) => +m[1] > 12) && !slashed.some((m) => +m[2] > 12);
  const unsure = slashed.length > 0 && !slashed.some((m) => +m[1] > 12 || +m[2] > 12);

  const spelling = new Map(known.map((o) => [o.toLowerCase(), o]));
  const lines = new Map<string, SalesLine>();
  const problems: { row: number; text: string }[] = [];
  let read = 0, joined = 0;
  body.forEach((r, i) => {
    if (r.every((c) => String(c ?? "").trim() === "")) return;
    const bad = (text: string) => void problems.push({ row: at + i + 2, text });
    const rawDate = String(cell(r, "date") ?? "").trim();
    if (/^(grand )?(sub)?totals?\b/i.test(rawDate) || (!rawDate && r.some((c) => /^(grand )?(sub)?totals?\b/i.test(String(c).trim())))) return; // the sums at the bottom
    if (!rawDate) return bad("No date");
    const date = dayOf(cell(r, "date"), dayFirst, date1904);
    if (!date) return bad(`"${rawDate.slice(0, 30)}" isn't a date KoreFi can read`);
    if (date > today) return bad(`${date} is in the future`);
    if (date < "2015-01-01") return bad(`${date} is too long ago`);
    if (String(cell(r, "gross") ?? "").trim() === "") return bad("No gross sales");
    const n = {} as Record<(typeof AMOUNTS)[number], number>;
    for (const f of AMOUNTS) {
      const v = amount(cell(r, f));
      if (v === null) return bad(`${LABEL[f]} isn't a number: "${String(cell(r, f)).slice(0, 30)}"`);
      n[f] = f === "discounts" || f === "refunds" ? Math.abs(v) : v;
    }
    if (n.orders < 0) return bad("Orders is below zero");
    const typed = String(cell(r, "outlet") ?? "").replace(/[\s|]+/g, " ").trim().slice(0, 80) || home;
    if (!spelling.has(typed.toLowerCase())) spelling.set(typed.toLowerCase(), typed);
    const line: SalesLine = { date, outlet: spelling.get(typed.toLowerCase())!, channel: channelName(String(cell(r, "channel") ?? "").replace(/[\s|]+/g, " ").trim().slice(0, 40)), ...n };
    read++;
    const same = lines.get(lineKey(line));
    if (!same) return void lines.set(lineKey(line), line);
    joined++;
    for (const f of AMOUNTS) same[f] += line[f];
  });
  for (const l of lines.values()) for (const f of AMOUNTS) l[f] = cents(l[f]);

  const notes: string[] = [];
  if (unsure) notes.push("Dates like 11/12/2026 were read as month/day/year. If yours are day first, write them as 2026-12-11.");
  else if (dayFirst) notes.push("Dates were read as day/month/year.");
  const grossName = String(cells[at][cols.gross!]).trim();
  if (!/^gross/i.test(plain(grossName))) notes.push(`Gross sales came from the "${grossName.slice(0, 40)}" column. Check it's before discounts and without tax.`);
  if (cols.outlet === undefined) notes.push(`There's no Outlet column, so everything goes under ${home}.`);
  if (cols.channel === undefined) notes.push("There's no Channel column, so everything counts as In store.");
  if (joined) notes.push(`${joined} ${joined === 1 ? "row was" : "rows were"} added to another row with the same day, outlet and channel.`);
  const missing = AMOUNTS.filter((f) => cols[f] === undefined);
  if (missing.length) notes.push(`Not in the file, so counted as 0: ${missing.map((f) => LABEL[f]).join(", ")}.`);
  return { lines: [...lines.values()], read, notes, problems };
}

/** The Excel file people fill in. The example is on its own sheet, so it can't be uploaded by accident. */
export function salesTemplate(): Uint8Array<ArrayBuffer> {
  const head = ["Date", "Outlet", "Channel", "Orders", "Gross sales", "Discounts", "Refunds", "Tax", "Tips"];
  const widths = { "!cols": head.map((h) => ({ wch: h === "Outlet" ? 24 : 14 })) };
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, Object.assign(XLSX.utils.aoa_to_sheet([head]), widths), "Sales");
  const help = [
    ["How to fill in the Sales sheet"],
    ["One row for each day, outlet and channel. Only Date and Gross sales are needed; leave the rest blank if you don't have it."],
    [],
    ["Column", "What goes in it"],
    ["Date", "The day of the sales, like 2026-12-01"],
    ["Outlet", "Which location. Spell it the same way each time"],
    ["Channel", "In store, Website, DoorDash, Uber Eats or Grubhub"],
    ["Orders", "How many orders"],
    ["Gross sales", "Sales before discounts and refunds, without tax and tips"],
    ["Discounts, Refunds, Tax, Tips", "Amounts for that day"],
    [],
    ["For example"],
    ["2026-12-01, Downtown, In store, 142 orders, 2384.50 gross sales, 96.00 discounts, 24.00 refunds, 178.84 tax, 211.00 tips"],
  ];
  XLSX.utils.book_append_sheet(book, Object.assign(XLSX.utils.aoa_to_sheet(help), { "!cols": [{ wch: 30 }, { wch: 60 }] }), "How to fill it in");
  return new Uint8Array(XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer);
}
