// Stores what KoreFi knows about Mon' Cafe (Settings) and gives it to the AI. Server only.
// It's one mc_connections row (piece "knowledge-base", content in `meta`), so it needs no new table. The connections
// API leaves that row out.

import { db, dbConfigured } from "./db";
import { MONCAFE_OUTLETS } from "./data";
import type { ConnectionRow } from "./engine";
import { NOTES, ROLE_IDS, ROLES, SHIFT_KEYS, SHIFTS, type Knowledge, type NoteKey } from "../knowledge";

export const KNOWLEDGE_PIECE = "knowledge-base";

/** Demo content, like the rest of Mon' Cafe's data, until it's edited in Settings. The menu is the one in its sales. */
const NORTH = ["Carol Stream", "Damen & Chicago", "Montrose & N Elston", "Gurnee", "Oak Park"];
const STARTER: Knowledge = {
  about: "Neighborhood cafes in and around Chicago serving coffee, bakery, breakfast and lunch. Sells in store, on its website, and on DoorDash, Uber Eats and Grubhub.",
  menu: "Coffee and tea: latte, oat latte, americano, cappuccino, cold brew, matcha latte\nBakery: butter croissant, almond croissant, pain au chocolat\nBreakfast: avocado toast, breakfast burrito, egg & cheese croissant\nLunch: turkey pesto panini, caprese sandwich, chicken club, quinoa bowl",
  suppliers: "Milk and dairy: order by 2 PM for next-morning delivery\nCoffee beans: order Monday, delivered Wednesday\nBakery: delivered daily at 5:30 AM",
  shifts: {
    changeover: "2 PM",
    needs: {
      weekdayMorning: { lead: 1, barista: 2, kitchen: 1 },
      weekdayAfternoon: { lead: 1, barista: 1, kitchen: 0 },
      weekendMorning: { lead: 1, barista: 3, kitchen: 1 },
      weekendAfternoon: { lead: 1, barista: 1, kitchen: 0 },
    },
  },
  pay: { lead: 21, barista: 17.5, kitchen: 18.5 },
  limits: { maxHours: 40, maxDays: 6, minRest: 12, breakAfter: 7.5, breakMinutes: 20 },
  managers: [
    { id: "m1", name: "Elena Torres", works: "Mon–Fri" },
    { id: "m2", name: "Marcus Reed", works: "Tue–Sat" },
  ],
  outlets: MONCAFE_OUTLETS.map((name) => ({ name, weekdays: "6:30 AM–7 PM", weekends: "7 AM–7 PM", managerId: NORTH.includes(name) ? "m1" : "m2" })),
};

const row = async () => (await db.select<ConnectionRow>("mc_connections", { org: "eq.moncafe", piece: `eq.${KNOWLEDGE_PIECE}`, order: "created_at.asc", limit: "1" }))[0] as ConnectionRow | undefined;

/** The saved parts over the starter ones. Keys it no longer has (an older version's notes) are left behind. */
const withStarter = (saved?: Record<string, unknown>) => Object.fromEntries(Object.entries(STARTER).map(([k, v]) => [k, saved?.[k] ?? v])) as Knowledge;

export const getKnowledge = async (): Promise<Knowledge> => withStarter((await row())?.meta);

/** Saves the parts given and keeps the rest. */
export async function saveKnowledge(patch: Partial<Knowledge>): Promise<Knowledge> {
  const existing = await row();
  const meta = { ...withStarter(existing?.meta), ...patch };
  if (existing) await db.update("mc_connections", existing.id, { meta });
  else await db.insert("mc_connections", { org: "moncafe", piece: KNOWLEDGE_PIECE, name: "Knowledge base", secret: "", meta });
  return meta;
}

function asText(k: Knowledge) {
  const manager = new Map(k.managers.map((m) => [m.id, m.name]));
  return [
    ...(Object.keys(NOTES) as NoteKey[]).filter((n) => k[n].trim()).map((n) => `${NOTES[n]}:\n${k[n].trim()}`),
    `Managers:\n${k.managers.map((m) => `${m.name}${m.works ? `, works ${m.works}` : ""}`).join("\n")}`,
    `Outlets:\n${k.outlets.map((o) => `${o.name}: weekdays ${o.weekdays || "not set"}, weekends ${o.weekends || "not set"}, manager ${manager.get(o.managerId) ?? "not set"}`).join("\n")}`,
    `Staff needed per shift (the changeover is at ${k.shifts.changeover}):\n${SHIFT_KEYS.map((s) => `${SHIFTS[s]}: ${ROLE_IDS.filter((r) => k.shifts.needs[s][r]).map((r) => `${k.shifts.needs[s][r]} ${ROLES[r].toLowerCase()}`).join(", ")}`).join("\n")}`,
    `Schedule rules: at most ${k.limits.maxHours} hours and ${k.limits.maxDays} days a week each, at least ${k.limits.minRest} hours off between shifts, a ${k.limits.breakMinutes}-minute meal break on shifts of ${k.limits.breakAfter} hours or longer.`,
  ].join("\n\n");
}

/**
 * An AI step's instructions with the knowledge base after them. Agents are told to answer "only from the data given",
 * so it's introduced as part of that data. If it can't be read the agent still runs, without it.
 */
export async function withKnowledge(instructions = ""): Promise<string> {
  if (!dbConfigured()) return instructions;
  try {
    return `${instructions}\n\nThe restaurant's knowledge base is below. It counts as data given: answer questions about the restaurant from it, and use it as background when it helps. Figures in reports come first. Keep to the format above, and don't guess what it leaves out.\n<knowledge_base>\n${asText(await getKnowledge())}\n</knowledge_base>`.trim();
  } catch (e) {
    console.warn("[moncafe] knowledge base not read:", e instanceof Error ? e.message : e);
    return instructions;
  }
}
