// A new restaurant's setup, step by step (/welcome). Which steps are done is one mc_connections row (piece
// "workspace-setup"); the answers go where the rest of KoreFi reads them: the org's name, and its outlets and time zone
// in the knowledge base. Server only.
import { db, everyOrg, orgTable } from "./db";
import { getKnowledge, saveKnowledge } from "./knowledge";
import { currentOrg, isDemoOrg, NoDataError } from "./org";
import { forgetOrgs } from "./orgs";
import { SETUP_PIECE } from "./people";
import { salesSummary } from "./sales";
import { FIELD_MAX } from "../knowledge";
import { DELIVERY_APP_IDS, OUTLETS_MAX, SETUP_STEPS, type DeliveryAppId, type SetupAnswer, type SetupStep, type SetupView } from "../setup";
import { validTz } from "../time";

type Meta = { done: SetupStep[]; apps?: DeliveryAppId[]; fromSales?: string[] };
const row = async () => (await db.select<{ id: string; meta: Meta }>("mc_connections", { piece: `eq.${SETUP_PIECE}`, order: "created_at.asc", limit: "1" }))[0];

/** An answer the person can fix: shown to them as it is. */
export class SetupError extends Error {}

const notDemo = () => {
  if (isDemoOrg()) throw new NoDataError("Mon' Cafe is the demo and is already set up. Sign in to a new restaurant to see its setup.");
};
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export async function getSetup(): Promise<SetupView> {
  notDemo();
  const [r, k, sales, [org]] = await Promise.all([row(), getKnowledge(), salesSummary(), everyOrg.select<{ name: string }>("mc_orgs", { select: "name", id: `eq.${currentOrg().id}` })]);
  const outlets = k.outlets.map((o) => o.name);
  return { name: org?.name ?? currentOrg().name, timezone: k.timezone, outlets, sales, apps: r?.meta.apps ?? null, done: r?.meta.done ?? [], fromSales: (r?.meta.fromSales ?? []).filter((o) => outlets.includes(o)) };
}

async function saveOutlets(names: string[]): Promise<void> {
  const { outlets } = await getKnowledge();
  await saveKnowledge({ outlets: names.map((name) => outlets.find((o) => same(o.name, name)) ?? { name, weekdays: "", weekends: "", managerId: "" }).map((o, i) => ({ ...o, name: names[i] })) });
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
  } else if (a.step === "review") {
    if (SETUP_STEPS.some((s) => s !== "review" && !before.done.includes(s))) throw new SetupError("Finish the other steps first.");
  } else if (a.step !== "welcome") throw new SetupError("That isn't a setup step.");
  // Read again: someone else at the restaurant may have answered another step meanwhile.
  const r = await row();
  const meta: Meta = { ...r?.meta, ...patch, done: SETUP_STEPS.filter((s) => s === a.step || r?.meta.done.includes(s)) };
  if (r) await db.update("mc_connections", r.id, { meta });
  else await db.insert("mc_connections", { piece: SETUP_PIECE, name: "Setup", secret: "", meta });
  return getSetup();
}
