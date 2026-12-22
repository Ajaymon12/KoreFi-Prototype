// The Ordering agent (Agents → Auto ordering), one function per node of its flow (lib/moncafe/pieces, template
// "auto-ordering"), laid out the way Activepieces would build it: fetch shifts → order list → who's on shift → ask staff →
// wait for replies → tell the manager who didn't reply → draft orders → manager approves → email suppliers → wait for
// the delivery → ask staff to check it → wait for replies → tell the manager what's missing → summary. Server only.
//
// The wait nodes (Wait for Replies, Request Approval, Delay For) pause the run (server/engine). Staff replies and
// the manager's buttons arrive in the chat (server/invites, server/whatsapp) and change the stock checks kept here, on the
// Schedule agent's store; the engine's clock looks at a paused node again and carries the run on once it's done.
//
// It reads the Schedule agent's shifts (or 7shifts / a Google Sheet) and never changes them.
// Staff reply in plain words ("whole milk 6, croissants 20", "usual", "nothing"), read without AI like the rest of
// the schedule chat (server/phrases). In this demo nothing is emailed to suppliers, and the nodes and messages say so.

import { appName, parseTime, ROLE_IDS, ROLES, timeText, type Knowledge } from "../knowledge";
import { DAY, isoDay } from "../time";
import { chaseOpen, first, invitedNames, inviteStaff, inviteSummary, list, mine, onTelegram, phoneOf, tag, type Ctx, type Job, type Store } from "./cover";
import { localDay } from "./phrases";
import { dayText, mondayOf, parseStaff } from "./schedule";
import { toIsoDay } from "./sheets";
import { restaurantName } from "./org";
import { escapeHtml, type Button } from "./telegram";
import { COLUMNS, FileError, KIND_NAME, type FileKind, type StoredFile } from "./files";

export type OrderJob = "stock-reply" | "deliver-reply";
const JOBS: OrderJob[] = ["stock-reply", "deliver-reply"];
export const isOrderJob = (j: Job) => (JOBS as string[]).includes(j.do);

export type OrderLine = { supplier: string; item: string; qty: number; unit: string };
export type Supplier = { name: string; items: OrderLine[]; days: number[] | null; note: string };
/** One shift today, as Fetch Shifts gives it (from 7shifts, a sheet or the KoreFi schedule). Times are minutes from midnight. */
export type TodayShift = { outlet: string; person: string; role: string; start: number; end: number };

/**
 * One outlet's stock check on one day. `state`: asked → replied (or late: no reply in time) → approve → approved → sent,
 * or skipped (nothing needed, not approved, or replaced by a newer run: `note`). `usualLines`: the usual order it was
 * asked about. `delivery`: asked → ok | missing | noreply, `checker` was asked.
 */
export type StockCheck = {
  id: string;
  outlet: string;
  date: string;
  person: string;
  suppliers: string[];
  usualLines: OrderLine[];
  notes: Record<string, string>;
  state: "asked" | "replied" | "late" | "approve" | "approved" | "sent" | "skipped";
  note?: string;
  lines: OrderLine[];
  unknown: string[];
  usual?: boolean;
  chat: string;
  messageId?: number;
  text?: string;
  checker?: string;
  delivery?: "asked" | "ok" | "missing" | "noreply";
  missing?: string[];
};

/** How long a bot takes to answer. */
const REPLY_IN = 8_000;
const DEMO_NOTE = "<i>In this demo, suppliers aren't emailed.</i>";

// ───────── The order list ─────────

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const keyOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const daysIn = (text: string) => WEEKDAYS.flatMap((d, n) => (new RegExp(`\\b${d.slice(0, 3)}(?:${d.slice(3)})?s?\\b`, "i").test(text) ? [n] : []));

/** Suppliers from My restaurant: the Order list's items, and from the Suppliers note the days each takes orders. */
export function suppliersOf(k: Knowledge): Supplier[] {
  const notes = new Map(
    k.suppliers.split("\n").flatMap((l) => {
      const i = l.indexOf(":");
      return i > 0 ? [[keyOf(l.slice(0, i)), l.slice(i + 1).trim()] as const] : [];
    }),
  );
  return k.orderList.split("\n").flatMap((line) => {
    const i = line.indexOf(":");
    const name = i > 0 ? line.slice(0, i).trim() : "";
    const items = line
      .slice(i + 1)
      .split(/[,;]/)
      .flatMap((part) => {
        const m = /^\s*(.+?)\s+(\d+(?:\.\d+)?)\s*(.*?)\s*$/.exec(part);
        return m ? [{ supplier: name, item: m[1], qty: Number(m[2]), unit: m[3] }] : [];
      });
    if (!name || !items.length) return [];
    const note = notes.get(keyOf(name)) ?? "";
    const days = daysIn(/\border(?:s|ed)?\b([^.;,]*)/i.exec(note)?.[1] ?? "");
    return [{ name, items, days: days.length ? days : null, note }];
  });
}

/**
 * Other names a column goes by, so a 7shifts export or an owner's own sheet reads as it is. 7shifts' real export
 * headers are a guess until one is seen: Employee / First name + Last name, Location, Position.
 */
const ALIASES: Record<string, string[]> = {
  date: ["day", "shiftdate", "workdate"],
  outlet: ["location", "store", "branch", "site"],
  name: ["employee", "employeename", "staff", "fullname", "user"],
  start: ["starttime", "shiftstart", "from", "in"],
  end: ["endtime", "shiftend", "to", "out"],
  role: ["position", "department", "job"],
  supplier: ["vendor", "distributor"],
  item: ["product", "itemname", "description"],
  usualamount: ["usual", "qty", "quantity", "amount", "par", "parlevel", "usualqty"],
  orderdays: ["days", "deliverydays", "orderday"],
  // A staff list (Schedule agent 2), as each scheduling app exports it.
  days: ["availability", "availabledays", "daysavailable", "workdays"],
  from: ["availablefrom", "availfrom", "earliest", "starttime", "start"],
  to: ["availableto", "availto", "latest", "endtime", "end"],
  maxhours: ["maxweeklyhours", "weeklyhours", "hourscap", "maxhrs", "maxhoursweek", "hoursperweek"],
  phone: ["mobile", "phonenumber", "cell", "mobilephone"],
  secondjob: ["otherjob", "secondaryjob"],
};

/** A sheet's cell by column name, whatever its case, spacing or other name (ALIASES). Throws if a required one is missing. */
function cellsOf(rows: Record<string, unknown>[], required: string[]) {
  const head = new Map(Object.keys(rows[0] ?? {}).map((h) => [keyOf(h), h]));
  const col = (c: string) => [keyOf(c), ...(ALIASES[keyOf(c)] ?? [])].map((k) => head.get(k)).find(Boolean);
  // "First name" + "Last name" make a Name.
  const split = !col("Name") && head.has("firstname") ? [head.get("firstname")!, head.get("lastname")] : null;
  const gone = required.filter((c) => !col(c) && !(split && keyOf(c) === "name"));
  if (rows.length && gone.length) throw new Error(`It has no ${gone.map((c) => `"${c}"`).join(", ")} column${gone.length === 1 ? "" : "s"}. Its columns are: ${Object.keys(rows[0]).join(", ")}.`);
  return (r: Record<string, unknown>, c: string) => {
    if (split && keyOf(c) === "name") return split.map((h) => String(r[h ?? ""] ?? "").trim()).filter(Boolean).join(" ");
    return String(r[col(c) ?? ""] ?? "").trim();
  };
}

/** A role as KoreFi names it, from any app's position ("Line cook" → Kitchen, "Supervisor" → Shift lead). */
function roleOf(text: string): string {
  const k = keyOf(text);
  const id = ROLE_IDS.find((r) => keyOf(r) === k || keyOf(ROLES[r]) === k);
  if (id) return ROLES[id];
  return /cook|kitchen|chef|prep|dish|line/.test(k) ? ROLES.kitchen : /lead|manager|supervisor|captain|head/.test(k) ? ROLES.lead : ROLES.barista;
}

/** A staff export from any scheduling app, with KoreFi's column names, so the Staff sheet reader (schedule.ts) takes it. */
export function normalizeStaff(rows: Record<string, unknown>[]): Record<string, string>[] {
  const cell = cellsOf(rows, ["Name", "Outlet", "Role", "Days", "From", "To", "Max hours"]);
  const time = (t: string) => t.replace(/^(\d{1,2}:\d{2}):\d{2}/, "$1");
  return rows.map((r) => ({ Name: cell(r, "Name"), Outlet: cell(r, "Outlet"), Role: roleOf(cell(r, "Role")), Days: cell(r, "Days"), From: time(cell(r, "From")), To: time(cell(r, "To")), "Max hours": cell(r, "Max hours").replace(/[^\d.]/g, ""), Phone: cell(r, "Phone"), "Second job": cell(r, "Second job") }));
}

/** "07:00:00" (Excel) reads as "07:00". */
const timeOf = (t: string) => parseTime(t.replace(/^(\d{1,2}:\d{2}):\d{2}/, "$1"));

/** An Order list sheet: Supplier, Item, Usual amount, and optionally Unit, Order days, Notes. */
function suppliersFromRows(rows: Record<string, unknown>[]): Supplier[] {
  const cell = cellsOf(rows, ["Supplier", "Item", "Usual amount"]);
  const out = new Map<string, Supplier>();
  for (const r of rows) {
    const name = cell(r, "Supplier");
    const qty = Number(cell(r, "Usual amount").replace(/[^\d.]/g, ""));
    if (!name || !cell(r, "Item") || !qty) continue;
    const s = out.get(name) ?? { name, items: [], days: null, note: cell(r, "Notes") };
    s.items.push({ supplier: name, item: cell(r, "Item"), qty, unit: cell(r, "Unit") });
    const days = daysIn(cell(r, "Order days"));
    if (days.length) s.days = days;
    out.set(name, s);
  }
  return [...out.values()];
}

/** A Shifts sheet: Date, Outlet, Name, Start, End, and optionally Role. Only `date`'s rows. */
function shiftsFromRows(rows: Record<string, unknown>[], date: string): TodayShift[] {
  const cell = cellsOf(rows, ["Date", "Outlet", "Name", "Start", "End"]);
  return rows.flatMap((r) => {
    const start = timeOf(cell(r, "Start"));
    const end = timeOf(cell(r, "End"));
    if (toIsoDay(cell(r, "Date")) !== date || !cell(r, "Name") || start == null || end == null) return [];
    const role = ROLE_IDS.find((id) => keyOf(id) === keyOf(cell(r, "Role")) || keyOf(ROLES[id]) === keyOf(cell(r, "Role"))) ?? "barista";
    return [{ outlet: cell(r, "Outlet"), person: cell(r, "Name"), role, start, end }];
  });
}

const amount = (l: Pick<OrderLine, "qty" | "unit">) => `${l.qty}${l.unit ? ` ${l.unit}` : ""}`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ───────── What staff write ─────────

const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 2)
    .map((w) => (w.length > 3 ? w.replace(/s$/, "") : w));

/** The order-list item a phrase names ("croissants 20" → butter croissants, the first that fits). */
function itemIn(part: string, items: OrderLine[]): OrderLine | undefined {
  const said = new Set(wordsOf(part));
  let best: OrderLine | undefined;
  let score = 0;
  for (const it of items) {
    const s = wordsOf(it.item).filter((w) => said.has(w)).length;
    if (s > score) [best, score] = [it, s];
  }
  return best;
}

type OrderReply = { kind: "usual" } | { kind: "none" } | { kind: "lines"; lines: OrderLine[]; unknown: string[] };

/** "usual", "nothing", or what's needed ("whole milk 6, oat milk 4"). Null: it isn't an answer to the stock check. */
export function readOrderReply(text: string, items: OrderLine[]): OrderReply | null {
  const t = text.trim().toLowerCase().replace(/[’‘]/g, "'");
  // "Do we need oat milk?" is a question for the Staff guide, not an order.
  if (t.endsWith("?")) return null;
  if (/^(?:the\s+)?usual\b|^same as (?:usual|always|last time)\b/.test(t)) return { kind: "usual" };
  if (/^(?:nothing|none|nope|no\b|all good|not today|we(?:'re| are) (?:good|fine|stocked)|we have (?:enough|everything))/.test(t)) return { kind: "none" };
  const lines: OrderLine[] = [];
  const unknown: string[] = [];
  for (const part of text.split(/[,;\n]|\band\b|&/i).map((p) => p.trim()).filter(Boolean)) {
    const it = itemIn(part, items);
    const n = /(\d+(?:\.\d+)?)/.exec(part);
    if (!it) {
      if (n) unknown.push(part);
      continue;
    }
    const line = { ...it, qty: n ? Number(n[1]) : it.qty };
    const at = lines.findIndex((l) => l.item === it.item);
    if (at >= 0) lines[at] = line;
    else lines.push(line);
  }
  return lines.length ? { kind: "lines", lines, unknown } : null;
}

/** "all here", or what didn't come ("missing the almond croissants"). Null: it isn't about the delivery. */
export function readDeliveryReply(text: string, lines: OrderLine[]): { ok: true } | { ok: false; missing: string[] } | null {
  const t = text.trim().toLowerCase().replace(/[’‘]/g, "'");
  if (/^(?:(?:it's |it is )?all (?:here|came|arrived|good|in)|everything (?:came|arrived|is here)|got (?:it all|everything)|delivered|all done)\b/.test(t)) return { ok: true };
  const m = /\b(?:missing|didn't (?:come|arrive)|short(?: on)?|no sign of)\s*:?\s*(.+)$/.exec(t);
  if (!m) return null;
  const parts = m[1].split(/[,;]|\band\b/).map((p) => p.replace(/^\s*(?:the|any|our)\s+/, "").trim()).filter(Boolean);
  return { ok: false, missing: parts.map((p) => (itemIn(p, lines) ? cap(itemIn(p, lines)!.item) : p)) };
}

// ───────── Who's on shift ─────────

const minuteOf = (d: Date) => d.getHours() * 60 + d.getMinutes();

/** Who to ask at an outlet: on shift now (the shift lead first), else on a shift later today. Only people KoreFi can message. */
function pickOnShift(shifts: TodayShift[], outlet: string, store: Store, ctx: Ctx): string | undefined {
  const at = minuteOf(ctx.now);
  const here = shifts.filter((s) => s.outlet === outlet && onTelegram(store, ctx, s.person));
  const pick = (xs: TodayShift[]) => (xs.find((s) => s.role === "lead") ?? xs[0])?.person;
  return pick(here.filter((s) => s.start <= at && at < s.end)) ?? pick(here.filter((s) => at < s.end).sort((a, b) => a.start - b.start));
}

/** Today's shifts on the KoreFi schedule, for the delivery check (it happens later than the morning fetch). */
const scheduleToday = (store: Store, date: string): TodayShift[] =>
  (store.weeks[mondayOf(date)]?.shifts ?? []).filter((s) => s.date === date && s.person && s.status !== "out").map((s) => ({ outlet: s.outlet, person: s.person!, role: s.role, start: s.start, end: s.end }));

// ───────── The nodes ─────────

/** `since`: when the run reached this node. `first`: the first time it's looked at (a wait node sends its messages then). */
export type Gate = { since: number; first: boolean };
export type StepResult = { done: true; output: unknown } | { done: false; output: unknown };
const done = (output: unknown): StepResult => ({ done: true, output });

const SOURCE: Record<string, string> = { api: "Scheduling app", "7shifts": "Scheduling app", drive: "Google Drive", ask: "A file you send", upload: "A file you send", korefi: "KoreFi" };
/** Where a data node's rows come from: a connected Google Sheet (Source "drive"), or the file the owner sent ("ask"). */
export type Source = { rows?: Record<string, unknown>[]; file?: StoredFile };
const ids = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
const checksOf = (store: Store, v: unknown) => {
  const want = new Set(ids(v));
  return (store.stock ?? []).filter((c) => want.has(c.id));
};
const minutes = (v: unknown, d: number) => Math.max(0, Number(v ?? d) || 0) * 60_000;
const names = (xs: string[]) => list([...new Set(xs.map(first))]);

// ───────── Files the owner sends (Source: "Ask me for a file each run") ─────────

const shiftCount = (shifts: TodayShift[], date: string) => `${shifts.length} shifts at ${new Set(shifts.map((s) => s.outlet)).size} outlets for ${dayText(date)}`;

/** What a file of `kind` gives today, as one line, or a FileError saying what's wrong with it. Checked as it comes in. */
export function checkFile(kind: FileKind, rows: Record<string, unknown>[], now: Date, k?: Knowledge): string {
  try {
    if (kind === "staff") {
      const { people, problems } = parseStaff(normalizeStaff(rows), (k?.outlets ?? []).map((o) => o.name));
      return `${people.length} staff at ${new Set(people.map((x) => x.outlet)).size} outlets${problems.length ? ` (${problems.length} rows skipped: ${problems[0]})` : ""}`;
    }
    if (kind === "shifts") {
      const date = localDay(now);
      const shifts = shiftsFromRows(rows, date);
      if (!shifts.length) throw new FileError(`It has no shifts for ${dayText(date)}. Send this week's schedule.`);
      return shiftCount(shifts, date);
    }
    const sups = suppliersFromRows(rows);
    if (!sups.length) throw new FileError("It has no items with a supplier and a usual amount.");
    return `${sups.length} suppliers, ${sups.reduce((n, x) => n + x.items.length, 0)} items`;
  } catch (e) {
    throw e instanceof FileError ? e : new FileError(e instanceof Error ? e.message : String(e));
  }
}

const KIND_OF: Record<string, FileKind> = { "scheduling/get_shifts": "shifts", "scheduling/get_staff": "staff", "korefi/get_order_list": "order-list" };
const asking = (input: Record<string, unknown>) => input.source === "ask" || input.source === "upload";

/** The kept file, if this run can use it: good for today, and (Ask every run) sent since the run got here. */
function usable(kind: FileKind, input: Record<string, unknown>, file: StoredFile | undefined, now: Date, since: number, k?: Knowledge): string | null {
  if (!file) return "none";
  if (input.every_run === "yes" && file.at < since) return "old";
  try {
    checkFile(kind, file.rows, now, k);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

function askFileText(kind: FileKind, file: StoredFile | undefined, problem: string, k: Knowledge) {
  const app = appName(k.schedulingApp);
  const known = !!k.schedulingApp && k.schedulingApp !== "none";
  const what =
    kind === "order-list"
      ? "Send me the order list here: a CSV or Excel file"
      : `${known ? `${app} isn't connected` : "I don't have a connection to your scheduling app"}, so send me ${kind === "staff" ? "your staff and their availability" : "this week's staff schedule"} here: a CSV or Excel file${known ? ` (${app}'s export works)` : ""}`;
  const last = file && problem !== "old" ? `\n\n<i>The last one I got (${escapeHtml(file.name)}): ${escapeHtml(problem)}</i>` : "";
  return `📎 <b>Auto ordering needs ${KIND_NAME[kind]}</b>\n${what}, or paste a Google Sheet link.\nIt needs the columns ${COLUMNS[kind]}.${last}\n\nThe run waits until it comes. You can also drop it in the KoreFi chat.`;
}

/** Source "Ask me for a file": the kept file's rows; else the owner is asked once (Telegram) and the node waits. */
export async function askedRows(kind: FileKind, input: Record<string, unknown>, store: Store, ctx: Ctx, gate: Gate, file?: StoredFile): Promise<{ rows: Record<string, unknown>[]; file: StoredFile } | StepResult> {
  const problem = usable(kind, input, file, ctx.now, gate.since, ctx.knowledge);
  if (!problem) {
    if (store.fileAsk?.kind === kind) delete store.fileAsk;
    return { rows: file!.rows, file: file! };
  }
  if (gate.first) {
    await ctx.io.manager(ctx.chat, askFileText(kind, file, problem, ctx.knowledge));
    store.fileAsk = { kind, at: ctx.now.getTime() };
  }
  return { done: false, output: { waitingFor: "file", kind, app: ctx.knowledge.schedulingApp, fmt: { counts: `Waiting for ${KIND_NAME[kind]} file` } } };
}

const fromFile = (f: StoredFile) => (f.sheetUrl ? `Google Sheet: ${f.name}` : `${f.name}, sent in ${f.from === "telegram" ? "Telegram" : "the KoreFi chat"}`);

/** Scheduling app → Get Shifts. Until the app is connected, its API source reads the KoreFi Schedule agent's shifts. */
async function getShifts(input: Record<string, unknown>, store: Store, ctx: Ctx, gate: Gate, src: Source): Promise<StepResult> {
  // "7shifts": saved before the piece covered every app; it's the app's API.
  const source = String(input.source ?? "api") === "7shifts" ? "api" : String(input.source ?? "api");
  const app = appName(input.app || ctx.knowledge.schedulingApp);
  const date = localDay(ctx.now);
  let shifts: TodayShift[];
  let readFrom: string;
  if (asking(input)) {
    const got = await askedRows("shifts", input, store, ctx, gate, src.file);
    if ("done" in got) return got;
    shifts = shiftsFromRows(got.rows, date);
    readFrom = fromFile(got.file);
  } else if (source === "drive") {
    if (!src.rows) throw new Error("Connect a sheet with “Shifts” in its name in Integrations → Google Sheets. It needs the columns Date, Outlet, Name, Start and End.");
    shifts = shiftsFromRows(src.rows, date);
    readFrom = "Shifts sheet";
  } else {
    if (!store.weeks[mondayOf(date)]) throw new Error(source === "api" ? `${cap(app)} isn't connected yet, so this step reads the KoreFi Schedule agent's shifts, and there's no schedule for this week. Run the Schedule agent first.` : "There's no staff schedule for this week. Run the Schedule agent first.");
    shifts = scheduleToday(store, date);
    readFrom = source === "api" ? `KoreFi Schedule agent (${app} isn't connected yet)` : "KoreFi Schedule agent";
  }
  return done({
    date,
    source: SOURCE[source] ?? source,
    readFrom,
    shifts,
    fmt: { counts: shiftCount(shifts, date), lines: shifts.slice(0, 12).map((s) => `${s.outlet}: ${s.person}, ${timeText(s.start)}–${timeText(s.end)}`).join("\n") },
  });
}

/** Scheduling app → Get Staff & Availability: the staff list a schedule is built from, in KoreFi's columns. */
async function getStaff(input: Record<string, unknown>, store: Store, ctx: Ctx, gate: Gate, src: Source): Promise<StepResult> {
  const app = appName(input.app || ctx.knowledge.schedulingApp);
  let rows: Record<string, unknown>[];
  let readFrom: string;
  if (asking(input)) {
    const got = await askedRows("staff", input, store, ctx, gate, src.file);
    if ("done" in got) return got;
    rows = got.rows;
    readFrom = fromFile(got.file);
  } else {
    if (!src.rows) throw new Error(input.source === "drive" ? "Connect a sheet with “Staff” in its name in Integrations → Google Sheets." : `${cap(app)} isn't connected yet, and there's no Staff sheet to stand in for it. Connect one in Integrations → Google Sheets, or set Source to Ask me for a file.`);
    rows = src.rows;
    readFrom = input.source === "drive" ? "Staff sheet" : `Staff sheet (${app} isn't connected yet)`;
  }
  let summary: string;
  try {
    summary = checkFile("staff", rows, ctx.now, ctx.knowledge);
  } catch (e) {
    throw new Error(e instanceof Error ? e.message : String(e));
  }
  const staff = normalizeStaff(rows);
  return done({ rows: staff, count: staff.length, app, readFrom, fmt: { counts: summary } });
}

/** KoreFi → Get Order List: each supplier's items and usual amounts, and the ones that take orders today. */
async function getOrderList(input: Record<string, unknown>, store: Store, ctx: Ctx, gate: Gate, src: Source): Promise<StepResult> {
  const source = String(input.source ?? "korefi");
  let every: Supplier[];
  let readFrom = "My restaurant: Suppliers, Order list";
  if (asking(input)) {
    const got = await askedRows("order-list", input, store, ctx, gate, src.file);
    if ("done" in got) return got;
    every = suppliersFromRows(got.rows);
    readFrom = fromFile(got.file);
  } else if (source === "drive") {
    if (!src.rows) throw new Error("Connect a sheet with “Order list” in its name in Integrations → Google Sheets. It needs the columns Supplier, Item and Usual amount.");
    every = suppliersFromRows(src.rows);
    readFrom = "Order list sheet";
  } else every = suppliersOf(ctx.knowledge);
  if (!every.length) throw new Error(source === "korefi" ? "The order list is empty. Add it in My restaurant, Order list." : "The order list has no items.");
  const all = String(input.suppliers ?? "today") === "all";
  const suppliers = every.filter((s) => all || !s.days || s.days.includes(ctx.now.getDay()));
  return done({
    source: SOURCE[source] ?? source,
    readFrom,
    suppliers,
    names: suppliers.map((s) => s.name),
    fmt: { counts: suppliers.length ? `${suppliers.length} of ${every.length} suppliers today · ${suppliers.reduce((n, s) => n + s.items.length, 0)} items` : "No supplier takes orders today", lines: suppliers.map((s) => `${s.name}: ${s.items.map((i) => `${i.item} ${amount(i)}`).join(", ")}`).join("\n") },
  });
}

/** KoreFi → Find Who's On Shift: one person per outlet that KoreFi can message (Telegram or WhatsApp). */
function findOnShift(input: Record<string, unknown>, store: Store, ctx: Ctx) {
  const shifts = (Array.isArray(input.shifts) ? input.shifts : []) as TodayShift[];
  // No supplier takes orders today: nobody needs asking.
  const outlets = ids(input.suppliers).length ? [...new Set(shifts.map((s) => s.outlet))].filter((o) => mine(ctx, o)) : [];
  const found = outlets.flatMap((outlet) => {
    const person = pickOnShift(shifts, outlet, store, ctx);
    return person ? [{ outlet, person }] : [];
  });
  const nobody = outlets.filter((o) => !found.some((f) => f.outlet === o));
  return {
    date: localDay(ctx.now),
    outlets: found,
    nobody,
    fmt: { counts: `${found.length} of ${outlets.length} outlets have someone to ask`, lines: [...found.map((f) => `${f.outlet}: ${f.person}`), ...(nobody.length ? [`Nobody on shift there is on Telegram or WhatsApp: ${list(nobody)}`] : [])].join("\n") },
  };
}

function askText(store: Store, c: StockCheck) {
  const usual = c.suppliers.map((s) => `<b>${escapeHtml(s)}</b>: ${escapeHtml(c.usualLines.filter((l) => l.supplier === s).map((i) => `${i.item} ${amount(i)}`).join(", "))}`).join("\n");
  const example = c.usualLines
    .slice(0, 2)
    .map((i) => `${i.item.toLowerCase()} ${Math.max(1, Math.round(i.qty * 0.75))}`)
    .join(", ");
  return `🧺 ${tag(store, c.person)}, stock check for ${escapeHtml(c.outlet)}. What do we need from ${escapeHtml(list(c.suppliers))} today?\n\nThe usual order:\n${usual}\n\nReply with what we need, like “${escapeHtml(example)}”, or “usual”, or “nothing”.`;
}

/** Telegram → Ask Staff on Shift: the stock question to each outlet's person, with the usual order. */
async function askStaff(input: Record<string, unknown>, store: Store, ctx: Ctx) {
  const people = (Array.isArray(input.on_shift) ? input.on_shift : []) as { outlet: string; person: string }[];
  const sups = (Array.isArray(input.order_list) ? input.order_list : []) as Supplier[];
  if (!sups.length) return { checks: [], asked: [], fmt: { counts: "Nobody asked: no supplier takes orders today" } };
  const date = localDay(ctx.now);
  const keepFrom = isoDay(Date.parse(`${date}T00:00:00Z`) - 14 * DAY);
  store.stock = (store.stock ?? []).filter((c) => c.date >= keepFrom && Array.isArray(c.usualLines));
  const created: StockCheck[] = [];
  for (const { outlet, person } of people) {
    // A newer run replaces today's earlier check for the outlet, if it isn't finished.
    for (const old of store.stock.filter((c) => c.outlet === outlet && c.date === date && ["asked", "replied", "late", "approve"].includes(c.state))) Object.assign(old, { state: "skipped", note: "replaced by a newer run" });
    const c: StockCheck = { id: String(store.nextId++), outlet, date, person, suppliers: sups.map((s) => s.name), usualLines: sups.flatMap((s) => s.items), notes: Object.fromEntries(sups.map((s) => [s.name, s.note])), state: "asked", lines: [], unknown: [], chat: ctx.chatFor(outlet) };
    store.stock.push(c);
    created.push(c);
    await ctx.io.group(askText(store, c));
    // Omar never answers, so the wait runs out.
    const script = ctx.bots.get(person);
    if (script && script !== "omar") store.queue.push({ at: ctx.now.getTime() + REPLY_IN * created.length, do: "stock-reply", person, week: mondayOf(date), problem: c.id });
  }
  return { checks: created.map((c) => c.id), asked: created.map((c) => ({ outlet: c.outlet, person: c.person })), fmt: { counts: `Asked ${created.length} ${created.length === 1 ? "person" : "people"}`, lines: created.map((c) => `${c.outlet}: ${c.person}`).join("\n") } };
}

/** Wait → Wait for Replies: done once everyone answered, or when the time runs out. */
/** Staff who haven't answered their invite for `week` (any shift still "waiting"). */
const notAnswered = (store: Store, week: string) => [...new Set((store.weeks[week]?.shifts ?? []).filter((s) => s.status === "waiting" && s.person).map((s) => s.person!))];

async function waitForReplies(input: Record<string, unknown>, store: Store, ctx: Ctx, gate: Gate): Promise<StepResult> {
  if (input.replies_to === "invites") {
    const week = String(input.week ?? "");
    const w = store.weeks[week];
    if (!w) throw new Error("There's no schedule for that week. This step needs Invite Staff's week.");
    const pending = notAnswered(store, week);
    const until = gate.since + minutes(input.minutes, 1);
    if (pending.length && ctx.now.getTime() < until) return { done: false, output: { waitingFor: pending, until: new Date(until).toISOString(), fmt: { counts: `Waiting for ${names(pending)}` } } };
    const asked = [...new Set(w.shifts.filter((s) => s.status && s.person).map((s) => s.person!))];
    const yes = asked.filter((n) => w.shifts.some((s) => s.person === n && s.status === "confirmed")).length;
    const out = w.shifts.filter((s) => s.status === "out").length;
    // The round is over: each manager gets one message with how it went and what's still open.
    await inviteSummary(store, week, ctx);
    return done({ week, no_reply: pending.map((name) => ({ name, phone: phoneOf(store, week, name) ?? "" })), fmt: { counts: `${yes} said yes · ${out} shifts to cover · ${pending.length} no reply` } });
  }
  const delivery = input.replies_to === "delivery";
  const checks = checksOf(store, input.checks);
  const pending = checks.filter((c) => (delivery ? c.delivery === "asked" : c.state === "asked"));
  const until = gate.since + minutes(input.minutes, 1);
  if (pending.length && ctx.now.getTime() < until) return { done: false, output: { waitingFor: pending.map((c) => (delivery ? c.checker! : c.person)), until: new Date(until).toISOString(), fmt: { counts: `Waiting for ${names(pending.map((c) => (delivery ? c.checker! : c.person)))}` } } };
  for (const c of pending) {
    if (delivery) c.delivery = "noreply";
    else c.state = "late";
  }
  const id = (f: (c: StockCheck) => boolean) => checks.filter(f).map((c) => c.id);
  if (delivery) {
    const ok = id((c) => c.delivery === "ok");
    const missing = id((c) => c.delivery === "missing");
    const noReply = id((c) => c.delivery === "noreply");
    return done({ checks: ids(input.checks), ok, missing, no_reply: noReply, fmt: { counts: `${ok.length} all here · ${missing.length} short · ${noReply.length} no reply` } });
  }
  const replied = id((c) => c.state === "replied");
  const nothing = id((c) => c.state === "skipped" && !c.note?.startsWith("replaced"));
  const noReply = id((c) => c.state === "late");
  return done({ checks: ids(input.checks), replied, nothing, no_reply: noReply, fmt: { counts: `${replied.length} replied · ${nothing.length} need nothing · ${noReply.length} no reply` } });
}

/** Telegram → Tell the Managers: who didn't answer the stock check, or what didn't arrive. Runs only when needed. */
async function tellManagers(input: Record<string, unknown>, store: Store, ctx: Ctx) {
  const checks = checksOf(store, input.checks);
  let sent = 0;
  if (input.about === "missing") {
    for (const c of checks.filter((x) => x.delivery === "missing" || x.delivery === "noreply")) {
      sent++;
      if (c.delivery === "missing") {
        const lines = (c.missing ?? []).map((m) => {
          const l = c.lines.find((x) => keyOf(x.item) === keyOf(m));
          return `• ${escapeHtml(m)}${l ? ` <i>(${escapeHtml(l.supplier)}, ${escapeHtml(amount(l))} ordered)</i>` : ""}`;
        });
        await ctx.io.manager(c.chat, `📦 <b>${escapeHtml(c.outlet)}'s delivery is short</b>\n${escapeHtml(first(c.checker!))} says this didn't come:\n${lines.join("\n")}`);
      } else {
        const phone = phoneOf(store, mondayOf(c.date), c.checker!);
        await ctx.io.manager(c.chat, `📦 <b>${escapeHtml(first(c.checker!))} hasn't confirmed the delivery</b>\n${escapeHtml(c.outlet)} · ${escapeHtml(list(c.suppliers))}${phone ? `\n📞 ${escapeHtml(phone)}` : ""}`);
      }
    }
    const summary = daySummary(checksOf(store, input.day));
    return { sent, checks: ids(input.checks), text: sent ? `Told the manager about ${sent} ${sent === 1 ? "outlet" : "outlets"}` : "Not needed: every delivery came", fmt: { summary } };
  }
  for (const c of checks.filter((x) => x.state === "late")) {
    sent++;
    const phone = phoneOf(store, mondayOf(c.date), c.person);
    await ctx.io.manager(c.chat, `🧺 <b>${escapeHtml(first(c.person))} hasn't answered the stock check</b>\n${escapeHtml(c.outlet)} · ${dayText(c.date)} · ${escapeHtml(list(c.suppliers))}${phone ? `\n📞 ${escapeHtml(phone)}` : ""}\n\nYou'll get the usual order to approve or skip.`);
  }
  return { sent, checks: ids(input.checks), text: sent ? `Told the manager about ${names(checks.filter((x) => x.state === "late").map((c) => c.person))}` : "Not needed: everyone replied" };
}

function daySummary(checks: StockCheck[]): string {
  const lines = checks
    .filter((c) => !c.note?.startsWith("replaced"))
    .map((c) => {
      const what =
        c.state === "sent"
          ? c.delivery === "ok"
            ? "ordered, all delivered ✅"
            : c.delivery === "missing"
              ? `ordered, missing ${list(c.missing ?? [])}`
              : c.delivery === "noreply"
                ? "ordered, delivery not confirmed"
                : "ordered, delivery not checked yet"
          : c.state === "skipped"
            ? (c.note ?? "nothing needed")
            : "not finished";
      return `• ${c.outlet}: ${what}${c.usual ? " (the usual)" : ""}`;
    });
  return lines.join("\n") || "No outlet was asked today.";
}

/** KoreFi → Draft Orders: each reply against the order list. No reply: the usual order, for the manager to decide. */
function draftOrders(input: Record<string, unknown>, store: Store) {
  const checks = checksOf(store, input.checks).filter((c) => c.state === "replied" || c.state === "late");
  for (const c of checks.filter((x) => x.state === "late")) Object.assign(c, { lines: c.usualLines, usual: true, unknown: [] });
  return {
    orders: checks.map((c) => c.id),
    fmt: { counts: `${checks.length} ${checks.length === 1 ? "order" : "orders"} drafted`, lines: checks.map((c) => `${c.outlet}: ${c.lines.length} items${c.state === "late" ? " (the usual, no reply)" : c.usual ? " (the usual)" : ""}`).join("\n") },
  };
}

/** The draft order, for the outlet's manager to approve. */
async function askManager(c: StockCheck, ctx: Ctx) {
  const late = c.state === "late";
  const usualOf = new Map(c.usualLines.map((i) => [i.item, i]));
  const blocks = c.suppliers.flatMap((name) => {
    const mine = c.lines.filter((l) => l.supplier === name);
    if (!mine.length) return [];
    const note = c.notes[name];
    const lines = mine.map((l) => {
      const u = usualOf.get(l.item);
      return `• ${escapeHtml(cap(l.item))}: ${escapeHtml(amount(l))}${!c.usual && u && u.qty !== l.qty ? ` <i>(usual ${escapeHtml(amount(u))})</i>` : ""}`;
    });
    return [`<b>${escapeHtml(name)}</b>${note ? `\n<i>${escapeHtml(note)}</i>` : ""}\n${lines.join("\n")}`];
  });
  const from = late ? `${escapeHtml(first(c.person))} didn't answer the stock check, so this is the usual order.` : `From ${escapeHtml(first(c.person))}'s stock check · ${dayText(c.date)}${c.usual ? " · the usual" : ""}`;
  c.text = `🧺 <b>Order for ${escapeHtml(c.outlet)}</b>\n${from}\n\n${blocks.join("\n\n")}${c.unknown.length ? `\n\nNot on today's order list: ${escapeHtml(c.unknown.join(", "))}` : ""}`;
  const buttons: Button[][] = [[{ text: late ? "Approve the usual" : "Approve and send", data: `order:${c.id}:y` }], ...(c.usual ? [] : [[{ text: "Order the usual instead", data: `order:${c.id}:u` }]]), [{ text: "Skip today", data: `order:${c.id}:n` }]];
  c.state = "approve";
  c.messageId = await ctx.io.manager(c.chat, c.text, buttons);
}

/** Telegram → Request Approval: each draft to its outlet's manager. Done once all are decided, or when the time runs out. */
async function requestApproval(input: Record<string, unknown>, store: Store, ctx: Ctx, gate: Gate): Promise<StepResult> {
  const checks = checksOf(store, input.orders);
  if (gate.first) for (const c of checks.filter((x) => x.state === "replied" || x.state === "late")) await askManager(c, ctx);
  const pending = checks.filter((c) => c.state === "approve");
  const until = gate.since + minutes(input.minutes, 240);
  if (pending.length && ctx.now.getTime() < until) return { done: false, output: { waitingFor: pending.map((c) => c.outlet), until: new Date(until).toISOString(), fmt: { counts: `Waiting for the manager: ${list(pending.map((c) => c.outlet))}` } } };
  for (const c of pending) {
    Object.assign(c, { state: "skipped", note: "not approved in time" });
    if (c.messageId && c.text) await ctx.io.editManager(c.chat, c.messageId, `${c.text}\n\n⏰ Not approved in time, so nothing was ordered.`);
  }
  const approved = checks.filter((c) => c.state === "approved").map((c) => c.id);
  const skipped = checks.filter((c) => c.state === "skipped").map((c) => c.id);
  return done({ approved, skipped, fmt: { counts: `${approved.length} approved · ${skipped.length} skipped` } });
}

/** The manager's answer: `y` approves the draft, `u` the usual order, `n` skips today. */
export async function decideOrder(store: Store, id: string, choice: string, ctx: Ctx): Promise<string> {
  const c = (store.stock ?? []).find((x) => x.id === id);
  if (!c) return "That order is too old.";
  if (!mine(ctx, c.outlet)) return "Another manager looks after this outlet.";
  if (c.state !== "approve") return c.state === "skipped" && c.note === "not approved in time" ? "This one timed out, so nothing was ordered." : "You've already answered this one.";
  const close = (line: string) => (c.messageId && c.text ? ctx.io.editManager(c.chat, c.messageId, `${c.text}\n\n${line}`) : Promise.resolve());
  const reachable = onTelegram(store, ctx, c.person);
  if (choice === "n") {
    Object.assign(c, { state: "skipped", note: "skipped by the manager" });
    await close("Skipped today.");
    if (reachable) await ctx.io.group(`${tag(store, c.person)}, no order for ${escapeHtml(c.outlet)} today.`);
    return "Skipped.";
  }
  if (choice === "u") Object.assign(c, { lines: c.usualLines, usual: true, unknown: [] });
  c.state = "approved";
  const to = c.suppliers.filter((s) => c.lines.some((l) => l.supplier === s));
  await close(`✅ Approved${c.usual ? " (the usual)" : ""}. It goes to ${escapeHtml(list(to))} by email next.\n${DEMO_NOTE}`);
  if (reachable) await ctx.io.group(`✅ ${tag(store, c.person)}, the ${escapeHtml(c.outlet)} order is approved.`);
  return "Order approved.";
}

/** Gmail → Send Email: one email per supplier for each approved order. Not sent in this demo; the step shows them. */
function sendEmails(input: Record<string, unknown>, store: Store) {
  const checks = checksOf(store, input.orders).filter((c) => c.state === "approved");
  const emails = checks.flatMap((c) =>
    c.suppliers.flatMap((s) => {
      const lines = c.lines.filter((l) => l.supplier === s);
      if (!lines.length) return [];
      return [{ to: s, subject: `Order from ${restaurantName()} ${c.outlet}, ${dayText(c.date)}`, body: `Hello,\n\nPlease deliver to ${restaurantName()} ${c.outlet}:\n${lines.map((l) => `• ${cap(l.item)}: ${amount(l)}`).join("\n")}\n\nThank you,\n${restaurantName()}` }];
    }),
  );
  for (const c of checks) c.state = "sent";
  return { orders: checks.map((c) => c.id), emails, sent: false, fmt: { counts: `${emails.length} ${emails.length === 1 ? "email" : "emails"} ready · not sent in this demo` } };
}

/** Wait → Delay For: until the delivery is due. Passes the orders on. */
function delayFor(input: Record<string, unknown>, ctx: Ctx, gate: Gate): StepResult {
  const until = gate.since + minutes(input.minutes, 2);
  const at = new Date(until).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const output = { orders: ids(input.orders), until: new Date(until).toISOString() };
  return ctx.now.getTime() >= until ? done({ ...output, fmt: { counts: `Waited until ${at}` } }) : { done: false, output: { ...output, fmt: { counts: `Until ${at}` } } };
}

/** Telegram → Ask Staff to Check the Delivery: whoever is on shift at the outlet now, else whoever ordered. */
async function askDelivery(input: Record<string, unknown>, store: Store, ctx: Ctx) {
  const today = scheduleToday(store, localDay(ctx.now));
  const asked: StockCheck[] = [];
  const nobody: string[] = [];
  for (const c of checksOf(store, input.orders).filter((x) => x.state === "sent" && !x.delivery)) {
    const who = pickOnShift(today, c.outlet, store, ctx) ?? (onTelegram(store, ctx, c.person) ? c.person : undefined);
    if (!who) {
      nobody.push(c.outlet);
      continue;
    }
    Object.assign(c, { checker: who, delivery: "asked" });
    asked.push(c);
    const lines = c.lines.map((l) => `• ${escapeHtml(cap(l.item))}: ${escapeHtml(amount(l))}`).join("\n");
    await ctx.io.group(`📦 ${tag(store, who)}, the ${escapeHtml(c.outlet)} order should be here:\n${lines}\n\nWrite “all here”, or what's missing, like “missing oat milk”.`);
    const script = ctx.bots.get(who);
    if (script && script !== "omar") store.queue.push({ at: ctx.now.getTime() + REPLY_IN * asked.length, do: "deliver-reply", person: who, week: mondayOf(c.date), problem: c.id });
  }
  return { checks: asked.map((c) => c.id), nobody, fmt: { counts: `Asked ${asked.length} ${asked.length === 1 ? "person" : "people"}${nobody.length ? ` · nobody to ask at ${list(nobody)}` : ""}` } };
}

/** The ordering nodes, by piece/op. Wait nodes may answer "not done yet" (the run pauses); so may the data nodes, asking for a file. */
export const ORDERING_STEPS = ["scheduling/get_staff", "telegram-bot/invite_staff", "korefi/auto_cover", "scheduling/get_shifts", "korefi/get_order_list", "korefi/find_on_shift", "telegram-bot/ask_staff", "wait/wait_for_replies", "telegram-bot/tell_managers", "korefi/draft_orders", "telegram-bot/request_approval", "gmail/send_email", "wait/delay_for", "telegram-bot/ask_delivery_check"];
export const WAIT_STEPS = ["wait/wait_for_replies", "telegram-bot/request_approval", "wait/delay_for"];

export async function orderingStep(key: string, input: Record<string, unknown>, store: Store, ctx: Ctx, gate: Gate, src: Source = {}): Promise<StepResult> {
  switch (key) {
    case "scheduling/get_shifts":
      return getShifts(input, store, ctx, gate, src);
    case "korefi/get_order_list":
      return getOrderList(input, store, ctx, gate, src);
    case "scheduling/get_staff":
      return getStaff(input, store, ctx, gate, src);
    case "telegram-bot/invite_staff": {
      const week = String(input.week ?? "");
      if (!store.weeks[week]) throw new Error("There's no schedule for that week. Week needs Build Schedule's weekStart.");
      // "When the manager taps Invite staff" (Schedule agent 2's hands-on demo): waits for the tap; the bots don't answer by themselves.
      if (input.when === "manager") {
        const only = staffList(input.only);
        // The demo's manager (by name): every staff answer is reported in their chat. A tap on Invite staff elsewhere moves it there.
        const boss = ctx.knowledge.managers.find((m) => m.name.toLowerCase() === String(input.manager ?? "").trim().toLowerCase());
        const outlet = boss && ctx.knowledge.outlets.find((o) => o.managerId === boss.id)?.name;
        const was = store.handsOn?.week === week ? store.handsOn.chat : undefined;
        store.handsOn = { week, only, chat: was ?? (outlet ? ctx.chatFor(outlet) : undefined) };
        const asked = invitedNames(store, week, only);
        if (!asked.length) return { done: false, output: { waitingFor: "manager", week, fmt: { counts: `Waiting for the manager to tap Invite staff (${list(only.map(first))})` } } };
        return done({ week, invited: asked, text: `Invited ${list(asked.map(first))}.`, fmt: { counts: `Invited ${list(asked.map(first))}` } });
      }
      const text = await inviteStaff(store, week, ctx);
      return done({ week, text, fmt: { counts: text } });
    }
    case "korefi/auto_cover": {
      const week = String(input.week ?? "");
      if (!store.weeks[week]) throw new Error("There's no schedule for that week.");
      store.autoChase = { week, callAfter: minutes(input.call_after, 15) };
      const chasing = await chaseOpen(store, week, ctx);
      return done({ week, callAfter: Number(input.call_after ?? 15), chasing, fmt: { counts: chasing.length ? `Chasing cover for ${chasing.length} ${chasing.length === 1 ? "shift" : "shifts"} now` : "On: any shift someone can't work gets chased" } });
    }
    case "korefi/find_on_shift":
      return done(findOnShift(input, store, ctx));
    case "telegram-bot/ask_staff":
      return done(await askStaff(input, store, ctx));
    case "wait/wait_for_replies":
      return waitForReplies(input, store, ctx, gate);
    case "telegram-bot/tell_managers":
      return done(await tellManagers(input, store, ctx));
    case "korefi/draft_orders":
      return done(draftOrders(input, store));
    case "telegram-bot/request_approval":
      return requestApproval(input, store, ctx, gate);
    case "gmail/send_email":
      return done(sendEmails(input, store));
    case "wait/delay_for":
      return delayFor(input, ctx, gate);
    case "telegram-bot/ask_delivery_check":
      return done(await askDelivery(input, store, ctx));
    default:
      throw new Error(`Unknown ordering step "${key}".`);
  }
}

/** The file a data node with Source "Ask me for a file" reads: undefined for any other node or source. */
export const fileKindOf = (key: string, input: Record<string, unknown>): FileKind | undefined => (asking(input) ? KIND_OF[key] : undefined);

/** Whether a paused wait node can go on, without changing anything (checked on every tick). */
/** "Nora Kim, Tessa Boyd": names, one each. */
const staffList = (v: unknown) => String(v ?? "").split(",").map((s) => s.trim()).filter(Boolean);

export function waitOver(key: string, input: Record<string, unknown>, store: Store, now: number, since: number, file?: StoredFile, k?: Knowledge): boolean {
  if (key === "telegram-bot/invite_staff") return invitedNames(store, String(input.week ?? ""), staffList(input.only)).length > 0;
  const kind = fileKindOf(key, input);
  if (kind) return usable(kind, input, file, new Date(now), since, k) === null;
  if (key === "wait/delay_for") return now >= since + minutes(input.minutes, 2);
  if (key === "wait/wait_for_replies" && input.replies_to === "invites") return now >= since + minutes(input.minutes, 1) || !notAnswered(store, String(input.week ?? "")).length;
  if (key === "telegram-bot/request_approval") return now >= since + minutes(input.minutes, 240) || !checksOf(store, input.orders).some((c) => c.state === "approve");
  const delivery = input.replies_to === "delivery";
  return now >= since + minutes(input.minutes, 1) || !checksOf(store, input.checks).some((c) => (delivery ? c.delivery === "asked" : c.state === "asked"));
}

// ───────── Replies in the chat ─────────

/** Waiting on this person for a stock check or a delivery: their next message may be the answer. */
export const waitingOn = (store: Store, name: string) => (store.stock ?? []).some((c) => (c.person === name && (c.state === "asked" || c.state === "late")) || (c.checker === name && c.delivery === "asked"));

/** A staff member's message, if it answers a stock check or a delivery check. False: it's for the Schedule agent. */
export async function orderingSays(store: Store, name: string, text: string, ctx: Ctx): Promise<boolean> {
  const checks = (store.stock ?? []).filter((c) => Array.isArray(c.usualLines));
  const order = checks.filter((c) => c.person === name && (c.state === "asked" || c.state === "late")).at(-1);
  const reply = order && readOrderReply(text, order.usualLines);
  if (order && reply) {
    if (reply.kind === "none") {
      Object.assign(order, { state: "skipped", note: "nothing needed" });
      await ctx.io.group(`Thanks ${tag(store, name)}, no order for ${escapeHtml(order.outlet)} today.`);
    } else {
      Object.assign(order, { state: "replied", usual: reply.kind === "usual", lines: reply.kind === "usual" ? order.usualLines : reply.lines, unknown: reply.kind === "lines" ? reply.unknown : [] });
      await ctx.io.group(`Thanks ${tag(store, name)}, I'll send it to your manager to approve.`);
    }
    return true;
  }
  const delivery = checks.filter((c) => c.checker === name && c.delivery === "asked").at(-1);
  const arrived = delivery && readDeliveryReply(text, delivery.lines);
  if (delivery && arrived) {
    if (arrived.ok) {
      delivery.delivery = "ok";
      await ctx.io.group(`✅ Thanks ${tag(store, name)}, the ${escapeHtml(delivery.outlet)} delivery is all here.`);
    } else {
      Object.assign(delivery, { delivery: "missing", missing: arrived.missing });
      await ctx.io.group(`Thanks ${tag(store, name)}. I'll tell your manager what's missing.`);
    }
    return true;
  }
  return false;
}

/** A bot's answer to a stock check: Nora sends a few items, Tessa the usual, Leo nothing. */
function botOrder(script: string, items: OrderLine[]) {
  if (script === "tessa") return "Usual please";
  if (script === "leo") return "Nothing today, we're stocked 👍";
  return items
    .slice(0, 4)
    .filter((_, i) => i !== 1)
    .map((i) => `${i.item.toLowerCase()} ${Math.max(1, Math.round(i.qty * 0.75))}`)
    .join(", ");
}

/** A demo bot's scripted reply, when it's due. */
export async function runOrderJob(store: Store, j: Job, ctx: Ctx) {
  if (ctx.now.getTime() - j.at > 3 * 3_600_000) return;
  const c = (store.stock ?? []).find((x) => x.id === j.problem);
  if (!c) return;
  if (j.do === "stock-reply" && (c.state === "asked" || c.state === "late")) {
    const text = botOrder(ctx.bots.get(c.person) ?? "", c.usualLines);
    await ctx.io.staff(c.person, text);
    await orderingSays(store, c.person, text, ctx);
  }
  if (j.do === "deliver-reply" && c.delivery === "asked" && c.checker) {
    // Tessa finds the last item missing; the others get everything.
    const text = ctx.bots.get(c.checker) === "tessa" && c.lines.length ? `Missing the ${c.lines.at(-1)!.item.toLowerCase()}` : "All here ✅";
    await ctx.io.staff(c.checker, text);
    await orderingSays(store, c.checker, text, ctx);
  }
}
