// A new restaurant's setup (/welcome): read their website or menu, connect messages, check what was found. Which steps
// are done is one mc_connections row (piece "workspace-setup"); the answers go where the rest of KoreFi reads them: the
// org's name, and its outlets, hours, notes and time zone in the knowledge base. Server only.
import { db, everyOrg, orgTable } from "./db";
import { editKnowledge, getKnowledge, saveKnowledge } from "./knowledge";
import { currentOrg, isDemoOrg, NoDataError } from "./org";
import { forgetOrgs } from "./orgs";
import { SETUP_PIECE } from "./people";
import { salesSummary } from "./sales";
import { SENDBLUE_PIECE } from "./sendblue";
import { SetupError } from "./setupError";
import { sharedBotOn } from "./sharedBot";
import { FIELD_MAX, noteMax, NOTES, parseHours, type OutletInfo } from "../knowledge";
import { withHours } from "../storeHours";
import { canMessage, DELIVERY_APP_IDS, DELIVERY_APPS, OUTLETS_MAX, SETUP_NOTES, SETUP_STEPS, type DeliveryAppId, type Messaging, type SetupAnswer, type SetupNote, type SetupOutlet, type SetupStep, type SetupView } from "../setup";
import { validTz } from "../time";

/** `done` may also hold the longer setup's steps: whoever answered those isn't asked to start again. */
type Meta = { done: string[]; apps?: DeliveryAppId[]; readFrom?: string; skipped?: boolean; checked?: boolean; /** Claude set the time zone, so their computer's isn't used. */ zoned?: boolean };
const row = async () => (await db.select<{ id: string; meta: Meta }>("mc_connections", { piece: `eq.${SETUP_PIECE}`, order: "created_at.asc", limit: "1" }))[0];

const notDemo = () => {
  if (isDemoOrg()) throw new NoDataError("Mon' Cafe is already set up. Sign in to a new restaurant to see its setup.");
};
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const field = (v: unknown) => String(v ?? "").replace(/[\s|]+/g, " ").trim();

export async function messaging(): Promise<Messaging> {
  const rows = await db.select<{ id: string; piece: string; name: string; meta: { shared?: boolean; defaultChatId?: string; defaultChatTitle?: string } }>("mc_connections", { select: "id,piece,name,meta", piece: `in.(telegram-bot,${SENDBLUE_PIECE})`, order: "created_at.desc" });
  const bots = rows.filter((r) => r.piece === "telegram-bot");
  const bot = bots.find((r) => r.meta.defaultChatId) ?? bots[0];
  const sb = rows.find((r) => r.piece === SENDBLUE_PIECE);
  return { telegram: bot ? { id: bot.id, name: bot.name, chat: bot.meta.defaultChatId ? (bot.meta.defaultChatTitle ?? "your chat") : null, shared: !!bot.meta.shared } : null, sendblue: sb ? { number: sb.name } : null };
}

export async function getSetup(): Promise<SetupView> {
  notDemo();
  const [r, k, sales, chats, [org]] = await Promise.all([row(), getKnowledge(), salesSummary(), messaging(), everyOrg.select<{ name: string }>("mc_orgs", { select: "name", id: `eq.${currentOrg().id}` })]);
  const was = r?.meta.done ?? [];
  return {
    name: org?.name ?? currentOrg().name,
    timezone: k.timezone,
    outlets: k.outlets.map(({ name, weekdays, weekends }) => ({ name, weekdays, weekends })),
    notes: Object.fromEntries(SETUP_NOTES.map((n) => [n, k[n]])) as Record<SetupNote, string>,
    messaging: chats,
    sharedBot: sharedBotOn(),
    sales,
    apps: r?.meta.apps ?? [],
    readFrom: r?.meta.readFrom ?? "",
    done: SETUP_STEPS.filter((s) => was.includes(s) || (s === "read" && was.includes("restaurant"))),
    skipped: !!r?.meta.skipped,
    checked: !!r?.meta.checked,
  };
}

async function note(patch: Partial<Meta>, ...steps: SetupStep[]): Promise<SetupView> {
  // Read now: someone else at the restaurant may have answered another step meanwhile.
  const r = await row();
  const meta: Meta = { ...r?.meta, ...patch, done: [...new Set([...(r?.meta.done ?? []), ...steps])] };
  if (r) await db.update("mc_connections", r.id, { meta });
  else await db.insert("mc_connections", { piece: SETUP_PIECE, name: "Setup", secret: "", meta });
  return getSetup();
}

const clean = (o: Partial<SetupOutlet> | undefined) => ({ name: field(o?.name).slice(0, FIELD_MAX), weekdays: parseHours(field(o?.weekdays)) ? field(o?.weekdays) : "", weekends: parseHours(field(o?.weekends)) ? field(o?.weekends) : "" });
/** Adds outlets that were read, and fills in hours that are missing. What's already there stays. */
async function addOutlets(given: unknown): Promise<void> {
  const found = (Array.isArray(given) ? given : []).map(clean).filter((o) => o.name);
  await editKnowledge(({ outlets }) => ({ outlets: withOutlets(outlets, found) }));
}
/** `had` with the ones in `found` that aren't there yet. */
export function withOutlets(had: OutletInfo[], found: SetupOutlet[]): OutletInfo[] {
  // The one it starts from, named after the restaurant, makes way for the real ones.
  const started = had.length === 1 && same(had[0].name, currentOrg().name) && !had[0].weekdays && !had[0].weekends && found.length > 0;
  const outlets = (started ? [] : had).map((o) => {
    const f = found.find((x) => same(x.name, o.name));
    return f && !o.weekdays && !o.weekends && !o.days?.some(Boolean) ? withHours(o, f) : o;
  });
  for (const f of found) if (!outlets.some((o) => same(o.name, f.name))) outlets.push({ ...f, managerId: "" });
  // One outlet to start from when none was found. Most have just the one.
  if (!outlets.length) outlets.push({ name: currentOrg().name.slice(0, FIELD_MAX), weekdays: "", weekends: "", managerId: "" });
  return outlets.slice(0, OUTLETS_MAX);
}

async function saveNotes(given: unknown): Promise<void> {
  const g = (given ?? {}) as Partial<Record<SetupNote, unknown>>;
  const notes: Partial<Record<SetupNote, string>> = {};
  for (const n of SETUP_NOTES) {
    const v = g[n];
    if (v === undefined) continue;
    if (typeof v !== "string" || v.length > noteMax(n)) throw new SetupError(`Keep “${NOTES[n]}” under ${noteMax(n).toLocaleString("en-US")} characters.`);
    notes[n] = v.trim();
  }
  await saveKnowledge(notes);
}

async function saveDetails(a: Extract<SetupAnswer, { step: "review" }>, before: SetupView): Promise<void> {
  const name = field(a.name).slice(0, FIELD_MAX);
  if (!name) throw new SetupError("Add your restaurant's name.");
  if (!validTz(a.timezone)) throw new SetupError("Pick a time zone from the list.");
  const { outlets: old } = await getKnowledge();
  const outlets = (Array.isArray(a.outlets) ? a.outlets : [])
    .map((o) => ({ was: field(o?.was), name: field(o?.name), weekdays: field(o?.weekdays), weekends: field(o?.weekends) }))
    .filter((o) => o.name || o.weekdays || o.weekends)
    .map(({ was, ...o }) => {
      if (!o.name) throw new SetupError("Give each outlet a name.");
      if ([o.name, o.weekdays, o.weekends].some((v) => v.length > FIELD_MAX)) throw new SetupError(`Keep “${o.name.slice(0, 30)}” and its hours under ${FIELD_MAX} characters each.`);
      if ([o.weekdays, o.weekends].some((v) => v && !parseHours(v))) throw new SetupError(`Write ${o.name}'s hours like “6:30 AM–7 PM”.`);
      // Its address, manager and separate hours per day aren't shown here, so they stay.
      const had = old.find((x) => same(x.name, was || o.name));
      return had ? { ...withHours(had, o), name: o.name } : { ...o, managerId: "" };
    });
  const shown = (Array.isArray(a.shown) ? a.shown : []).map(field);
  if (Array.isArray(a.shown)) outlets.push(...old.filter((x) => !shown.some((n) => same(n, x.name)) && !outlets.some((o) => same(o.name, x.name))));
  if (!outlets.length) throw new SetupError("Add at least one outlet.");
  if (outlets.length > OUTLETS_MAX) throw new SetupError(`KoreFi takes up to ${OUTLETS_MAX} outlets for now.`);
  const twice = outlets.find((o, i) => outlets.findIndex((x) => same(x.name, o.name)) !== i);
  if (twice) throw new SetupError(`There are two outlets called ${twice.name}. Give each its own name.`);
  await saveNotes(a.notes);
  await saveKnowledge({ timezone: a.timezone, outlets });
  if (name !== before.name) {
    await orgTable.rename(currentOrg().id, name);
    forgetOrgs();
  }
}

/** Their Claude added something (server/claude/restaurant). Counts as the first step, once that's been skipped. */
export async function addedByClaude({ zoned }: { zoned: boolean }): Promise<void> {
  const r = await row();
  const first = !!r?.meta.done.includes("read") && !r.meta.readFrom;
  if ((zoned && !r?.meta.zoned) || first) await note({ ...(zoned && { zoned }), ...(first && { readFrom: "your Claude" }) });
}

/** Saves one answer and returns where setup is now. */
export async function answerSetup(a: SetupAnswer): Promise<SetupView> {
  notDemo();
  const before = await getSetup();
  if (a.step === "messages") {
    if (!canMessage(before.messaging) && a.skip !== true) throw new SetupError("Connect Telegram or Sendblue first.");
    return note({}, "messages");
  }
  if (a.step === "review") {
    if (!before.done.includes("read") || !before.done.includes("messages")) throw new SetupError("Finish the other steps first.");
    await saveDetails(a, before);
    return note({ checked: true }, "review");
  }
  if (a.step === "read" || a.step === "skip") {
    // Pressed twice, or in another tab: what's been checked since isn't put back.
    if (before.done.includes("read")) return before;
    if (a.step === "read") await saveNotes(a.notes);
    if (validTz(a.timezone) && !(await row())?.meta.zoned) await saveKnowledge({ timezone: a.timezone });
    await addOutlets(a.step === "read" ? a.outlets : []);
    return a.step === "skip" ? note({ skipped: true }, ...SETUP_STEPS) : note({ readFrom: field(a.from).slice(0, 200) }, "read");
  }
  if (a.step === "knowledge") {
    await saveNotes(a.notes);
    if (a.outlets?.length) await addOutlets(a.outlets);
    if (a.timezone && validTz(a.timezone)) await saveKnowledge({ timezone: a.timezone });
    return a.from && !before.readFrom ? note({ readFrom: field(a.from).slice(0, 200) }) : getSetup();
  }
  if (a.step === "sales") {
    // What a sales file shows that nobody typed: outlets they didn't list, and the delivery apps they sell on.
    const { outlets } = await getKnowledge();
    const extra = (before.sales?.outlets ?? []).map((o) => o.name).filter((o) => !outlets.some((x) => same(x.name, o)));
    if (extra.length) await saveKnowledge({ outlets: [...outlets, ...extra.map((name) => ({ name, weekdays: "", weekends: "", managerId: "" }))].slice(0, OUTLETS_MAX) });
    return note({ apps: DELIVERY_APP_IDS.filter((x) => before.apps.includes(x) || before.sales?.channels.some((c) => c.name === DELIVERY_APPS[x])) });
  }
  throw new SetupError("That isn't a setup step.");
}
