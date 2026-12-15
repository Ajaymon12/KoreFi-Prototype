// The Inventory agent's first question (node "Set up the stock list"). When My restaurant → Stock items is empty, KoreFi
// asks the outlet's manager in Telegram for what they count and order, and they answer however is easiest: a voice
// note, text, a photo of a supplier invoice, a PDF, an Excel or CSV file, or a Google Sheet link. Gemini reads it.
// KoreFi works out what a manager doesn't know offhand (how much to keep on hand, from the sales forecast and the
// recipes; shelf space), asks only for what it can't tell (price, supplier), shows the list with ✅ Looks right, and
// saves it to My restaurant → Stock items (and Suppliers). Then the run carries on to the count. Server only.

import { fmtNum, keyOf, stockItemsOf, suppliersOf, usageOf } from "../inventory";
import { ask, askWithFile } from "./ai";
import type { Ctx, Store } from "./cover";
import { demandFor } from "./inventory";
import { saveKnowledge } from "./knowledge";
import type { Gate, StepResult } from "./ordering";
import { localDay } from "./phrases";
import { escapeHtml, type Button } from "./telegram";

export const SETUP_STEP = "telegram-bot/ask_stock_list";

type Draft = { name: string; unit?: string | null; pack?: number | null; supplier?: string | null; price?: number | null; priceFor?: "case" | "unit" | null; keep?: number | null; shelf?: number | null };
type SupplierDraft = { name: string; orderBy?: string | null; delivery?: string | null; days?: string | null };
export type StockSetup = {
  id: string;
  /** The manager's chat: only messages from it count. */
  chat: string;
  outlet: string;
  state: "asked" | "done" | "late";
  items: Draft[];
  suppliers: SupplierDraft[];
  heard: { voice: number; text: number; file: number; photo: number };
  messageId?: number;
  text?: string;
  saved?: number;
};
/** What the manager sent: text (typed, or a voice note's transcript), a file's rows, or a photo / PDF to read. */
export type SetupInput = { text?: string; voice?: boolean; rows?: Record<string, string>[]; file?: { bytes: Buffer; mimeType: string; name: string }; caption?: string };
type Read = { items: Draft[]; suppliers: SupplierDraft[]; remove: string[] };

const done = (output: unknown): StepResult => ({ done: true, output });
const minutes = (v: unknown, d: number) => (Number(v) > 0 ? Number(v) : d) * 60_000;
const same = (a: string, b: string) => keyOf(a).replace(/e?s$/, "") === keyOf(b).replace(/e?s$/, "");
const money = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
const clean = (s: string) => s.replace(/[,\n:]/g, " ").replace(/\s+/g, " ").trim();

export const stockSetupOpen = (store: Store, chat: string) => store.stockSetup?.state === "asked" && store.stockSetup.chat === chat;

// ───────── The node ─────────

const askText = (outlet: string) =>
  `📦 <b>Let's set up your stock list</b>\nBefore I can work out orders for ${escapeHtml(outlet)}, I need what you count and order. Send it however is easiest:\n\n🎙 a voice note: “whole milk, gallons, cases of 4, $18 a case from the dairy”\n📸 a photo of a supplier invoice or order sheet\n📄 a PDF, an Excel file or a Google Sheet link\n\nI'll work out how much to keep on hand from your sales, and only ask what I can't tell.`;

/** Telegram → Set Up the Stock List: passes when My restaurant has stock items; otherwise asks the manager and waits. */
export async function stockSetupStep(input: Record<string, unknown>, store: Store, ctx: Ctx, gate: Gate): Promise<StepResult> {
  if (gate.first) {
    const have = stockItemsOf(ctx.knowledge);
    if (have.length) return done({ skipped: true, items: have.length, fmt: { counts: `Already set up: ${have.length} stock items in My restaurant`, lines: "Nothing to ask the manager." } });
    const want = String(input.outlet ?? "").trim();
    const outlet = ctx.knowledge.outlets.find((o) => keyOf(o.name) === keyOf(want))?.name ?? ctx.knowledge.outlets[0]?.name ?? want;
    const s: StockSetup = { id: String(store.nextId++), chat: ctx.chatFor(outlet), outlet, state: "asked", items: [], suppliers: [], heard: { voice: 0, text: 0, file: 0, photo: 0 } };
    store.stockSetup = s;
    await say(s, ctx, askText(outlet));
    return { done: false, output: { waitingFor: "the manager", fmt: { counts: `Asked the ${outlet} manager for the stock list` } } };
  }
  const s = store.stockSetup;
  if (s?.state === "done") {
    const h = s.heard;
    return done({
      items: s.saved,
      fmt: {
        counts: `${s.saved} stock items saved to My restaurant`,
        lines: [`From ${[h.voice && `${h.voice} voice`, h.text && `${h.text} text`, h.photo && `${h.photo} photo`, h.file && `${h.file} file`].filter(Boolean).join(", ") || "the manager"}`, ...s.items.map((d) => d.name)].join("\n"),
      },
    });
  }
  if (s?.state === "asked" && ctx.now.getTime() < gate.since + minutes(input.minutes, 60)) return { done: false, output: { waitingFor: "the manager", fmt: { counts: `${s.items.length} items so far` } } };
  if (s?.state === "asked") {
    s.state = "late";
    await say(s, ctx, "⏰ No stock list yet, so there's no count or order today. Run the Inventory agent again when you have it.");
  }
  throw new Error("The manager didn't send the stock list in time.");
}

export const stockSetupWaitOver = (input: Record<string, unknown>, store: Store, now: number, since: number) => store.stockSetup?.state !== "asked" || now >= since + minutes(input.minutes, 60);

async function say(s: StockSetup, ctx: Ctx, html: string, buttons?: Button[][]) {
  if (s.messageId && s.text) await ctx.io.editManager(s.chat, s.messageId, s.text);
  s.text = html;
  s.messageId = await ctx.io.manager(s.chat, html, buttons);
}

// ───────── Reading what the manager sent ─────────

const EXAMPLE = '{"items":[{"name":"Whole milk","unit":"gallon","pack":4,"supplier":"Milk and dairy","price":18,"priceFor":"case","keep":null,"shelf":null}],"suppliers":[{"name":"Milk and dairy","orderBy":"2 PM","delivery":"next morning","days":null}],"remove":[]}';

function instructions(items: Draft[]) {
  return `You turn what a cafe manager sends into their stock list: the things they count and order from suppliers. Reply with JSON only, no other text, like:
${EXAMPLE}
Rules:
- Only what they said or what the document shows. Unknown fields are null. Never invent a price or a supplier.
- name: the item, capitalised, without the container ("Oat milk", not "Oat milk cartons"; "Matcha", not "Matcha tins"); plural for things counted one by one ("Butter croissants").
- unit: one counted thing: "gallon", "carton (32 oz)", "bag (5 lb)", "tin (1 lb)", "bottle (750 ml)", or "each" for things counted one by one.
- pack: how many units come in the case or box it's ordered in; 1 when bought one at a time.
- price: a number; priceFor "case" for the price of the case or box, "unit" for one unit.
- supplier: who they buy it from, as they name it.
- keep / shelf: only if they say how many they keep on hand / how many fit.
- An invoice or order sheet: one item per product line, its vendor is every line's supplier, the case size comes from the pack or description, the price is the line's unit price (priceFor "case" when the line is ordered by the case).
- They may be changing the list so far (below): return only the items that change, named as on the list, with only the fields that change. Items to take off go in "remove" by name.
- suppliers: only when they say when to order (orderBy like "2 PM" or "noon"; days like "Monday and Thursday", null for any day) or when it arrives (delivery like "next morning" or "in 2 days").
The list so far:
${items.length ? items.map((d) => `- ${d.name}: unit ${d.unit ?? "?"}, pack ${d.pack ?? "?"}, supplier ${d.supplier ?? "?"}, price ${d.price ?? "?"}${d.priceFor ? ` per ${d.priceFor}` : ""}`).join("\n") : "(empty)"}`;
}

function parse(text: string): Read {
  const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  if (!json) throw new Error("I couldn't read any items in that.");
  const r = JSON.parse(json) as Partial<Read>;
  const items = (Array.isArray(r.items) ? r.items : []).filter((d): d is Draft => !!d && typeof d.name === "string" && !!d.name.trim());
  const suppliers = (Array.isArray(r.suppliers) ? r.suppliers : []).filter((d): d is SupplierDraft => !!d && typeof d.name === "string" && !!d.name.trim());
  return { items, suppliers, remove: (Array.isArray(r.remove) ? r.remove : []).map(String) };
}

/** Gemini reads the message, the file's rows, or the photo / PDF. Called outside the store lock (it takes seconds). */
export async function readSetupInput(input: SetupInput, items: Draft[]): Promise<Read> {
  const rules = instructions(items);
  if (input.file) {
    const prompt = `This is a ${/pdf/i.test(input.file.mimeType) ? "document" : "photo"} the manager sent for their stock list${input.caption ? `, with the note: “${input.caption}”` : ""}. Read every product line.`;
    return parse(await askWithFile({ prompt, instructions: rules, bytes: input.file.bytes, mimeType: input.file.mimeType }));
  }
  const rows = input.rows?.slice(0, 200).map((r) => Object.entries(r).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join("; "));
  const prompt = rows ? `A spreadsheet the manager sent for their stock list, one row a line:\n${rows.join("\n")}` : `The manager says: “${input.text ?? ""}”`;
  return parse((await ask({ prompt, instructions: rules })).text);
}

// ───────── The list so far ─────────

function merge(s: StockSetup, r: Read) {
  for (const name of r.remove) s.items = s.items.filter((d) => !same(d.name, name));
  for (const d of r.items) {
    const was = s.items.find((x) => same(x.name, d.name));
    const fields = Object.fromEntries(Object.entries(d).filter(([k, v]) => v != null && v !== "" && k !== "name")) as Partial<Draft>;
    if (was) Object.assign(was, fields);
    else s.items.push({ name: d.name.trim(), ...fields });
  }
  for (const d of r.suppliers) {
    const was = s.suppliers.find((x) => same(x.name, d.name));
    const fields = Object.fromEntries(Object.entries(d).filter(([k, v]) => v != null && v !== "" && k !== "name"));
    if (was) Object.assign(was, fields);
    else s.suppliers.push({ name: d.name.trim(), ...fields });
  }
}

const missingOf = (d: Draft) => [!d.unit && "unit", !d.supplier && "supplier", d.price == null && "price"].filter(Boolean) as string[];
const packOf = (d: Draft) => (d.pack && d.pack > 1 ? Math.round(d.pack) : 1);
const casePrice = (d: Draft) => Math.round((d.price ?? 0) * (d.priceFor === "unit" ? packOf(d) : 1) * 100) / 100;
const unitBase = (d: Draft) => (d.unit ?? "each").replace(/\(.*\)/, "").trim() || "each";
const priceText = (d: Draft) => (packOf(d) > 1 ? `${money(casePrice(d))} a case` : unitBase(d) === "each" ? `${money(casePrice(d))} each` : `${money(casePrice(d))} a ${unitBase(d)}`);
const noteLine = (d: Draft, keep: number, shelf: number) =>
  `${clean(d.name)}: ${clean(d.unit ?? "each")}, ${packOf(d) > 1 ? `case of ${packOf(d)}, ` : ""}keep ${fmtNum(keep)}, shelf ${fmtNum(shelf)}, ${clean(d.supplier ?? "")}, ${priceText(d)}`;

/**
 * Keep levels the manager didn't give: about a day of use at the outlet (the same weekdays of the last 4 weeks of
 * sales, through My restaurant → What each menu item uses). An item no recipe uses keeps half a case. Shelf: 3 days.
 */
function levels(s: StockSetup, ctx: Ctx) {
  const ready = s.items.filter((d) => d.unit);
  const items = stockItemsOf({ stockItems: ready.map((d) => noteLine(d, 1, 1)).join("\n") });
  const { usage } = usageOf(ctx.knowledge, items);
  const demand = items.length ? demandFor(s.outlet, localDay(ctx.now), items, usage, []) : null;
  return s.items.map((d) => {
    const daily = demand ? (demand.use[keyOf(clean(d.name))] ?? []).slice(0, 7).reduce((a, b) => a + b, 0) / 7 : 0;
    const fromSales = daily > 0;
    const keep = d.keep ?? (fromSales ? Math.max(1, Math.ceil(daily)) : Math.max(1, Math.ceil(packOf(d) / 2)));
    const shelf = d.shelf ?? Math.max(Math.ceil(keep * 3), packOf(d) * 2);
    return { d, keep, shelf, fromSales: d.keep == null && fromSales, guessed: d.keep == null && !fromSales };
  });
}

/** Suppliers named on the list with no line in My restaurant → Suppliers yet: next-morning delivery, order by 2 PM. */
function supplierLines(s: StockSetup, ctx: Ctx) {
  const existing = (ctx.knowledge.suppliers ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const known = suppliersOf(ctx.knowledge).map((r) => r.name);
  const lines = [...existing];
  const assumed: string[] = [];
  const names = [...new Set([...s.suppliers.map((x) => x.name), ...s.items.map((d) => d.supplier).filter((x): x is string => !!x)])];
  for (const name of names) {
    const said = s.suppliers.find((x) => same(x.name, name));
    const told = said && (said.orderBy || said.delivery || said.days);
    const at = known.findIndex((k) => same(k, name));
    if (at >= 0 && !told) continue;
    const line = `${clean(name)}: order ${said?.days ? `${clean(said.days)} ` : ""}by ${clean(said?.orderBy ?? "2 PM")}, delivered ${clean(said?.delivery ?? "next morning")}`;
    if (!told) assumed.push(name);
    const i = lines.findIndex((l) => same(l.split(":")[0], name));
    if (i >= 0) lines[i] = line;
    else lines.push(line);
  }
  return { text: lines.join("\n"), assumed };
}

function recap(s: StockSetup, ctx: Ctx, heard?: string): { html: string; buttons?: Button[][] } {
  const rows = levels(s, ctx);
  const missing = rows.filter((r) => missingOf(r.d).length);
  const groups = new Map<string, typeof rows>();
  for (const r of rows) groups.set(r.d.supplier || "Supplier not said yet", [...(groups.get(r.d.supplier || "Supplier not said yet") ?? []), r]);
  const block = [...groups].map(([sup, rs]) => `<b>${escapeHtml(sup)}</b>\n${rs.map((r) => `• ${escapeHtml(r.d.name)}: ${escapeHtml(r.d.unit ?? "unit?")}${packOf(r.d) > 1 ? `, case of ${packOf(r.d)}` : ""}${r.d.price != null ? `, ${priceText(r.d)}` : ""} · keep ${fmtNum(r.keep)}, shelf ${fmtNum(r.shelf)}`).join("\n")}`).join("\n\n");
  const { assumed } = supplierLines(s, ctx);
  const sales = rows.filter((r) => r.fromSales).length;
  const guessed = rows.filter((r) => r.guessed).map((r) => r.d.name);
  const notes = [
    sales ? `ℹ️ Keep levels are about a day of your sales at ${escapeHtml(s.outlet)}; shelf is about 3 days. Say “keep 12 whole milk” to change one.` : "",
    guessed.length ? `ℹ️ No recipe uses ${escapeHtml(guessed.join(", "))}, so I kept half a case. Tell me if it should be more.` : "",
    assumed.length ? `🚚 I've assumed ${escapeHtml(assumed.join(", "))} ${assumed.length === 1 ? "takes" : "take"} orders until 2 PM and ${assumed.length === 1 ? "delivers" : "deliver"} the next morning. Tell me if not.` : "",
  ].filter(Boolean);
  const head = `${heard ? `${heard}\n\n` : ""}📦 <b>Stock list · ${s.items.length} ${s.items.length === 1 ? "item" : "items"}</b> · ${escapeHtml(s.outlet)}`;
  if (!s.items.length) return { html: `${head}\n\nI couldn't find any items in that. Try a voice note like “whole milk, gallons, cases of 4, $18 a case from the dairy”.` };
  const need = missing.length ? `\n\n❓ <b>Still need</b>\n${missing.map((r) => `• ${escapeHtml(r.d.name)}: ${missingOf(r.d).join(" and ")}`).join("\n")}` : "";
  const html = `${head}\n\n${block}${need}${notes.length ? `\n\n${notes.join("\n")}` : ""}\n\n${missing.length ? "Send the rest, or correct anything, by voice or text." : "Correct anything by voice or text, or save it."}`;
  return { html, buttons: missing.length ? undefined : [[{ text: "✅ Looks right, save it", data: `inv:setup:ok` }]] };
}

/** What the manager sent, read: added to the list, and the list sent back. A failed read is said, the list kept. */
export async function applySetupInput(store: Store, chat: string, input: SetupInput, read: Read | Error, ctx: Ctx) {
  const s = store.stockSetup;
  if (!s || s.state !== "asked" || s.chat !== chat) return;
  const heard = input.voice && input.text ? `🎙 “${escapeHtml(input.text)}”` : undefined;
  if (read instanceof Error) {
    await ctx.io.manager(chat, `${heard ? `${heard}\n\n` : ""}⚠️ I couldn't read that: ${escapeHtml(read.message)} Try again, or say the items in a voice note.`);
    return;
  }
  s.heard[input.file ? (/pdf/i.test(input.file.mimeType) ? "file" : "photo") : input.rows ? "file" : input.voice ? "voice" : "text"]++;
  merge(s, read);
  const r = recap(s, ctx, heard);
  await say(s, ctx, r.html, r.buttons);
}

/** The notes the list becomes: Stock items, and Suppliers with any new supplier's line. */
export function setupNotes(s: StockSetup, ctx: Ctx) {
  return { stockItems: levels(s, ctx).map((r) => noteLine(r.d, r.keep, r.shelf)).join("\n"), suppliers: supplierLines(s, ctx).text };
}

/** ✅ Looks right: saves My restaurant → Stock items (and any new Suppliers lines), and the run carries on to the count. */
export async function saveStockSetup(store: Store, ctx: Ctx): Promise<string> {
  const s = store.stockSetup;
  if (!s || s.state !== "asked") return s?.state === "done" ? "It's already saved." : "That stock list is too old.";
  if (!s.items.length || s.items.some((d) => missingOf(d).length)) return "A few things are still missing.";
  const notes = setupNotes(s, ctx);
  await saveKnowledge(notes);
  s.state = "done";
  s.saved = s.items.length;
  if (s.messageId && s.text) await ctx.io.editManager(s.chat, s.messageId, s.text);
  s.messageId = undefined;
  await ctx.io.manager(s.chat, `✅ <b>Saved ${s.items.length} stock items</b> to My restaurant → Stock items. Change them there or tell me any time.\n\nStarting today's count at ${escapeHtml(s.outlet)} now.`);
  return "Saved.";
}
