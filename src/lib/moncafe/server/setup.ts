// A new restaurant's setup, step by step (/welcome). Which steps are done is one mc_connections row (piece
// "workspace-setup"); the answers go where the rest of KoreFi reads them: the org's name, and its outlets, hours,
// managers, notes and time zone in the knowledge base. Telegram and Sendblue connect through their own routes. Server only.
import { db, everyOrg, orgTable } from "./db";
import { getKnowledge, saveKnowledge } from "./knowledge";
import { currentOrg, isDemoOrg, NoDataError } from "./org";
import { forgetOrgs } from "./orgs";
import { SETUP_PIECE } from "./people";
import { salesSummary } from "./sales";
import { SENDBLUE_PIECE } from "./sendblue";
import { FIELD_MAX, NOTE_MAX, NOTES, parseHours, type Manager } from "../knowledge";
import { canMessage, DELIVERY_APP_IDS, OUTLETS_MAX, SETUP_NOTES, SETUP_STEPS, type DeliveryAppId, type Messaging, type OutletHours, type SetupAnswer, type SetupNote, type SetupStep, type SetupView } from "../setup";
import { validTz } from "../time";

type Meta = { done: SetupStep[]; apps?: DeliveryAppId[]; fromSales?: string[] };
const row = async () => (await db.select<{ id: string; meta: Meta }>("mc_connections", { piece: `eq.${SETUP_PIECE}`, order: "created_at.asc", limit: "1" }))[0];

/** An answer the person can fix: shown to them as it is. */
export class SetupError extends Error {}

const notDemo = () => {
  if (isDemoOrg()) throw new NoDataError("Mon' Cafe is the demo and is already set up. Sign in to a new restaurant to see its setup.");
};
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

async function messaging(): Promise<Messaging> {
  const rows = await db.select<{ id: string; piece: string; name: string; meta: { defaultChatId?: string; defaultChatTitle?: string } }>("mc_connections", { select: "id,piece,name,meta", piece: `in.(telegram-bot,${SENDBLUE_PIECE})`, order: "created_at.desc" });
  const bot = rows.find((r) => r.piece === "telegram-bot");
  const sb = rows.find((r) => r.piece === SENDBLUE_PIECE);
  return { telegram: bot ? { id: bot.id, name: bot.name, chat: bot.meta.defaultChatId ? (bot.meta.defaultChatTitle ?? "your chat") : null } : null, sendblue: sb ? { number: sb.name } : null };
}

export async function getSetup(): Promise<SetupView> {
  notDemo();
  const [r, k, sales, chats, [org]] = await Promise.all([row(), getKnowledge(), salesSummary(), messaging(), everyOrg.select<{ name: string }>("mc_orgs", { select: "name", id: `eq.${currentOrg().id}` })]);
  const outlets = k.outlets.map((o) => o.name);
  const manager = new Map(k.managers.map((m) => [m.id, m.name]));
  const hours = k.outlets.map((o) => ({ name: o.name, weekdays: o.weekdays, weekends: o.weekends, manager: manager.get(o.managerId) ?? "" }));
  const notes = Object.fromEntries(SETUP_NOTES.map((n) => [n, k[n]])) as Record<SetupNote, string>;
  return { messaging: chats, hours, notes, name: org?.name ?? currentOrg().name, timezone: k.timezone, outlets, sales, apps: r?.meta.apps ?? null, done: r?.meta.done ?? [], fromSales: (r?.meta.fromSales ?? []).filter((o) => outlets.includes(o)) };
}

async function saveOutlets(names: string[]): Promise<void> {
  const { outlets } = await getKnowledge();
  await saveKnowledge({ outlets: names.map((name) => outlets.find((o) => same(o.name, name)) ?? { name, weekdays: "", weekends: "", managerId: "" }).map((o, i) => ({ ...o, name: names[i] })) });
}

const field = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();

/** Hours and managers, for the outlets already there. A manager is kept by name, so the same one can run several. */
async function saveHours(given: unknown): Promise<void> {
  const { outlets, managers } = await getKnowledge();
  const list = Array.isArray(given) ? (given as Partial<OutletHours>[]) : [];
  const kept: Manager[] = [];
  const next = outlets.map((o) => {
    const g = list.find((x) => x?.name === o.name);
    if (!g) throw new SetupError("Your outlets changed since this page opened. Reload it and try again.");
    const [weekdays, weekends, name] = [field(g.weekdays), field(g.weekends), field(g.manager)];
    if ([weekdays, weekends, name].some((v) => v.length > FIELD_MAX)) throw new SetupError(`Keep ${o.name}'s hours and manager under ${FIELD_MAX} characters each.`);
    if ([weekdays, weekends].some((v) => v && !parseHours(v))) throw new SetupError(`Write ${o.name}'s hours like “6:30 AM–7 PM”.`);
    if (!name) return { ...o, weekdays, weekends, managerId: "" };
    let m = kept.find((x) => same(x.name, name));
    if (!m) kept.push((m = { ...(managers.find((x) => same(x.name, name)) ?? { id: crypto.randomUUID().slice(0, 8), works: "" }), name }));
    return { ...o, weekdays, weekends, managerId: m.id };
  });
  await saveKnowledge({ outlets: next, managers: kept });
}

async function saveNotes(given: unknown): Promise<void> {
  const g = (given ?? {}) as Partial<Record<SetupNote, unknown>>;
  const notes: Partial<Record<SetupNote, string>> = {};
  for (const n of SETUP_NOTES) {
    const v = g[n];
    if (v === undefined) continue;
    if (typeof v !== "string" || v.length > NOTE_MAX) throw new SetupError(`Keep “${NOTES[n]}” under ${NOTE_MAX.toLocaleString("en-US")} characters.`);
    notes[n] = v.trim();
  }
  await saveKnowledge(notes);
}

/** Saves one step and returns where setup is now. */
export async function answerSetup(a: SetupAnswer): Promise<SetupView> {
  notDemo();
  const before = await getSetup();
  const patch: Partial<Meta> = {};
  if (a.step === "restaurant") {
    const name = String(a.name ?? "").replace(/\s+/g, " ").trim().slice(0, FIELD_MAX);
    if (!name) throw new SetupError("Add your restaurant's name.");
    const typed = (Array.isArray(a.outlets) ? a.outlets : []).map((o) => String(o).replace(/[\s|]+/g, " ").trim()).filter(Boolean);
    const outlets = typed.filter((o, i) => typed.findIndex((x) => same(x, o)) === i);
    if (!outlets.length) throw new SetupError("Add at least one outlet. If you only have one, its street or area is enough.");
    if (outlets.length > OUTLETS_MAX) throw new SetupError(`KoreFi takes up to ${OUTLETS_MAX} outlets for now.`);
    const long = outlets.find((o) => o.length > FIELD_MAX);
    if (long) throw new SetupError(`"${long.slice(0, 30)}…" is too long. Keep each outlet under ${FIELD_MAX} characters, one per line.`);
    if (!validTz(a.timezone)) throw new SetupError("Pick a time zone from the list.");
    if (name !== before.name) {
      await orgTable.rename(currentOrg().id, name);
      forgetOrgs();
    }
    await saveKnowledge({ timezone: a.timezone });
    await saveOutlets(outlets);
  } else if (a.step === "sales") {
    // Outlets the file has and the person didn't list. Review shows them, so a misspelling is caught there.
    const extra = (before.sales?.outlets ?? []).map((o) => o.name).filter((o) => !before.outlets.some((x) => same(x, o)));
    if (extra.length) {
      await saveOutlets([...before.outlets, ...extra]);
      patch.fromSales = [...before.fromSales, ...extra];
    }
  } else if (a.step === "apps") {
    if (!Array.isArray(a.apps) || a.apps.some((x) => !DELIVERY_APP_IDS.includes(x))) throw new SetupError("Pick from the delivery apps listed.");
    patch.apps = DELIVERY_APP_IDS.filter((x) => a.apps.includes(x));
  } else if (a.step === "messages") {
    if (!canMessage(before.messaging)) throw new SetupError("Connect Telegram or Sendblue first.");
  } else if (a.step === "hours") await saveHours(a.outlets);
  else if (a.step === "knowledge") await saveNotes(a.notes);
  else if (a.step === "review") {
    if (SETUP_STEPS.some((s) => s !== "review" && !before.done.includes(s))) throw new SetupError("Finish the other steps first.");
  } else if (a.step !== "welcome") throw new SetupError("That isn't a setup step.");
  // Read again: someone else at the restaurant may have answered another step meanwhile.
  const r = await row();
  const meta: Meta = { ...r?.meta, ...patch, done: SETUP_STEPS.filter((s) => s === a.step || r?.meta.done.includes(s)) };
  if (r) await db.update("mc_connections", r.id, { meta });
  else await db.insert("mc_connections", { piece: SETUP_PIECE, name: "Setup", secret: "", meta });
  return getSetup();
}
