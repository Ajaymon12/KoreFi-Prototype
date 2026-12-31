// Stores what KoreFi knows about the restaurant (My restaurant) and gives it to the AI. Server only.
// It's one mc_connections row (piece "knowledge-base", content in `meta`), so it needs no new table. The connections
// API leaves that row out.

import { STOCK_NOTE } from "../stockList";
import { hoursText } from "../storeHours";
import { db, dbConfigured } from "./db";
import { DEFAULT_TZ, tzName, tzOr } from "../time";
import { MONCAFE_OUTLETS } from "./data";
import { hasDemoData, isDemoOrg } from "./org";
import type { ConnectionRow } from "./engine";
import { NOTES, PRIVATE_NOTES, ROLE_IDS, ROLES, SHIFT_KEYS, SHIFTS, PREFERENCES_MAX, type Knowledge, type NoteKey, type OutletInfo, type Preference, type PreferenceChange } from "../knowledge";

export const KNOWLEDGE_PIECE = "knowledge-base";

/** Demo content, like the rest of Mon' Cafe's data, until it's edited in My restaurant. The menu is the one in its sales. */
const NORTH = ["Carol Stream", "Damen & Chicago", "Montrose & N Elston", "Gurnee", "Oak Park"];
export const STARTER: Knowledge = {
  schedulingApp: "",
  timezone: DEFAULT_TZ,
  followUps: {},
  preferences: [],
  alertOnFailure: true,
  about: "Neighborhood cafes in and around Chicago serving coffee, bakery, breakfast and lunch. Sells in store, on its website, and on DoorDash, Uber Eats and Grubhub.",
  menu: "Coffee and tea: latte, oat latte, americano, cappuccino, cold brew, matcha latte\nBakery: butter croissant, almond croissant, pain au chocolat\nBreakfast: avocado toast, breakfast burrito, egg & cheese croissant\nLunch: turkey pesto panini, caprese sandwich, chicken club, quinoa bowl",
  suppliers: "Milk and dairy: order by 2 PM for next-morning delivery\nCoffee beans: order Monday and Thursday by noon, delivered in 2 days\nBakery: order by 1 PM, delivered daily at 5:30 AM\nProduce: order by 3 PM, delivered next morning",
  stockItems: STOCK_NOTE,
  usage:
    "Latte: whole milk 9 oz, espresso beans 18 g\nIced latte: whole milk 8 oz, espresso beans 18 g\nCappuccino: whole milk 6 oz, espresso beans 18 g\nMocha: whole milk 8 oz, espresso beans 18 g\nChai latte: whole milk 8 oz\nMatcha latte: whole milk 9 oz, matcha 4 g\nOat latte: oat milk 9 oz, espresso beans 18 g\nEspresso: espresso beans 18 g\nAmericano: espresso beans 18 g\nCold brew: espresso beans 25 g\nButter croissant: butter croissants 1\nEgg & cheese croissant: butter croissants 1\nAlmond croissant: almond croissants 1\nAvocado toast: avocados 0.5",
  bigOrders: "Fri, Hyde Park: 40 lattes, 30 butter croissants, 20 almond croissants. Office breakfast for Northwind, not confirmed",
  orderList: "Milk and dairy: whole milk 8 gal, oat milk 6 cartons, cream 2 qt\nCoffee beans: house espresso 10 lb, decaf 2 lb\nBakery: butter croissants 24, almond croissants 12, pain au chocolat 12, sourdough 4 loaves, ciabatta 10",
  recipes: "Latte (12 oz): 2 espresso shots, 9 oz steamed milk, thin foam\nOat latte: same as a latte, with oat milk\nMatcha latte (12 oz): 2 tsp matcha whisked in 2 oz hot water, then 9 oz steamed milk\nCold brew: 1 part concentrate to 1 part water over ice\nAvocado toast: 2 slices sourdough, half an avocado, lemon, chili flakes, salt\nBreakfast burrito: 2 eggs, cheddar, potatoes, salsa, 12-inch tortilla\nTurkey pesto panini: turkey, pesto, mozzarella, tomato on ciabatta, press 4 minutes",
  howTo: "Dial in espresso: 18 g in, 36 g out, in 25 to 30 seconds\nDate labels: label everything you open or prep with the date. Prepped food is thrown out after 3 days, opened milk after 5\nAllergens: almond croissant and pesto contain nuts. Use a clean pitcher for oat milk\nRefunds: the shift lead approves any refund over $15\nMachine or fridge broken: tell the shift lead, who calls the manager",
  opening: "Turn on the espresso machine and grinder\nCheck fridges read 41°F or below\nCheck the bakery delivery against the order\nDial in espresso\nFill milk, cups and lids\nSet out the pastry case\nCount the cash drawer\nUnlock the door and switch on the sign",
  team: "Roy Zhou is my go-to closer. Ask him first for afternoon cover.\nJasmine Chen: don't ask her for Sundays, that's family day.\nNora Kim always says yes, so don't lean on her: ask others first if she already has 4 shifts that week.\nOmar Hayes rarely picks up the phone. Ask him last.\nPrefer our own Hyde Park people, but borrowing from 87th & Stoney is fine: it's close.",
  upkeep: "1st: change the water filter if the indicator is on\n5th: deep clean the walk-in fridge\n10th: descale the espresso machine\n15th: clean the ice machine\n20th: clean the hood and vents\n25th: check fire extinguishers and first aid kit",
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
  limits: { maxHours: 40, maxDays: 6, minRest: 12, breakAfter: 7.5, breakMinutes: 20, remindBefore: 3, breakPremiumHours: 1 },
  managers: [
    { id: "m1", name: "Elena Torres", works: "Mon–Fri" },
    { id: "m2", name: "Marcus Reed", works: "Tue–Sat" },
  ],
  outlets: MONCAFE_OUTLETS.map((name) => ({ name, weekdays: "6:30 AM–7 PM", weekends: "7 AM–7 PM", managerId: NORTH.includes(name) ? "m1" : "m2" })),
};

const row = async () => (await db.select<ConnectionRow>("mc_connections", { piece: `eq.${KNOWLEDGE_PIECE}`, order: "created_at.asc", limit: "1" }))[0] as ConnectionRow | undefined;

/** Every other restaurant starts empty, with only the usual schedule rules: nothing here may be taken for its own. */
const none = { lead: 0, barista: 0, kitchen: 0 };
const BLANK: Knowledge = {
  ...STARTER,
  ...(Object.fromEntries((Object.keys(NOTES) as NoteKey[]).map((n) => [n, ""])) as Record<NoteKey, string>),
  shifts: { changeover: STARTER.shifts.changeover, needs: { weekdayMorning: none, weekdayAfternoon: none, weekendMorning: none, weekendAfternoon: none } },
  pay: none,
  managers: [],
  outlets: [],
};

/** The saved parts over the starter ones. Keys it no longer has (an older version's notes) are left behind. */
const withStarter = (saved?: Record<string, unknown>) => {
  const k = Object.fromEntries(Object.entries(hasDemoData() ? STARTER : BLANK).map(([key, v]) => [key, saved?.[key] ?? v])) as Knowledge;
  // A rule added since they were saved.
  return { ...k, limits: { ...STARTER.limits, ...k.limits } };
};

/**
 * The engine's "local time" is the restaurant's: shift timing in cover, ordering and labor reads the clock with
 * getHours() / getDay(), so the server process keeps its time zone set to Settings → General. Set whenever the
 * knowledge is read or saved (every tick reads it), so a hosted server in UTC still says 8 AM in Chicago.
 * One clock for the whole server, so only the demo sets it: those agents run on the demo's data alone, and another
 * restaurant's time zone must not move them. Anything new should use lib/moncafe/time (zoned) instead.
 */
export function setRestaurantClock(tz: unknown) {
  if (!isDemoOrg()) return;
  const want = tzOr(tz);
  if (process.env.TZ !== want) process.env.TZ = want;
}

export const getKnowledge = async (): Promise<Knowledge> => {
  const k = withStarter((await row())?.meta);
  setRestaurantClock(k.timezone);
  return k;
};

/**
 * Saves what `change` makes of the knowledge as it is now. Two at once (Claude sends several things together) would each
 * save over the other, so a save only counts if nobody else saved since it was read, and is made again if they did.
 */
export async function editKnowledge(change: (now: Knowledge) => Partial<Knowledge>): Promise<Knowledge> {
  for (let tries = 0; tries < 8; tries++) {
    const existing = await row();
    const now = withStarter(existing?.meta);
    const next = { ...now, ...change(now) };
    const meta = { ...next, v: crypto.randomUUID() };
    if (existing) {
      const was = (existing.meta as { v?: string }).v;
      if (!(await db.updateWhere("mc_connections", { id: `eq.${existing.id}`, "meta->>v": was ? `eq.${was}` : "is.null" }, { meta })).length) {
        await new Promise((r) => setTimeout(r, 40 + Math.random() * 120));
        continue;
      }
    } else {
      const made = await db.insert<ConnectionRow>("mc_connections", { piece: KNOWLEDGE_PIECE, name: "Knowledge base", secret: "", meta });
      // Someone else's first save got in before this one: theirs is the one that's read, so this goes on top of it.
      if ((await row())?.id !== made.id) {
        await db.remove("mc_connections", made.id);
        continue;
      }
    }
    setRestaurantClock(next.timezone);
    return next;
  }
  throw new Error("Someone else is saving the restaurant's details right now. Try again in a moment.");
}

/** Saves the parts given and keeps the rest. */
export const saveKnowledge = (patch: Partial<Knowledge>): Promise<Knowledge> => editKnowledge(() => patch);

/** Adds, edits, removes or puts back one preference. Returns the knowledge as saved, and the one that was written. */
export async function changePreference(change: PreferenceChange, source: Preference["source"] = "owner"): Promise<{ knowledge: Knowledge; preference?: Preference }> {
  const knowledge = await getKnowledge();
  const list = knowledge.preferences;
  const now = new Date().toISOString();
  let next = list;
  let preference: Preference | undefined;
  if ("forget" in change) next = list.filter((p) => p.id !== change.forget);
  else if ("restore" in change) next = [...list.filter((p) => p.id !== change.restore.id), change.restore].sort((a, b) => a.at.localeCompare(b.at));
  else {
    const { id, text } = change.preference;
    const old = list.find((p) => p.id === id);
    const same = list.find((p) => p.text.toLowerCase() === text.toLowerCase() && p.id !== id);
    if (same) return { knowledge, preference: same };
    // Said again in chat, it's what the owner said now; typed over in Settings, it keeps where it came from.
    preference = old && source === "owner" ? { ...old, text, editedAt: now } : { id: old?.id ?? crypto.randomUUID().slice(0, 8), text, source, at: now };
    next = old ? list.map((p) => (p.id === old.id ? preference! : p)) : [...list, preference];
  }
  if (next.length > PREFERENCES_MAX) throw new Error(`KoreFi keeps ${PREFERENCES_MAX} preferences at most. Remove one in Settings first.`);
  return { knowledge: await saveKnowledge({ preferences: next }), preference };
}

/** How the owner likes their answers, with ids so the chat can replace one. Only for what answers the owner. */
const preferenceText = ({ preferences }: Knowledge) =>
  preferences.length
    ? `How the owner wants to be answered. Apply each one to every answer it concerns, even when the question doesn't mention it. They come before the style and length above; they never change a figure:\n${preferences.map((p) => `- ${p.text} [${p.id}]`).join("\n")}`
    : "";

/** An outlet with its own hours per day also says where it is; the others read as they always have. */
const outletText = (o: OutletInfo) =>
  o.days
    ? [`${o.name}: open ${hoursText(o.days) || "hours not set"}`, [o.street, o.city, [o.state, o.zip].filter(Boolean).join(" ")].filter(Boolean).join(", "), o.phone, o.timezone && `on ${tzName(o.timezone)} time`].filter(Boolean).join("; ")
    : `${o.name}: weekdays ${o.weekdays || "not set"}, weekends ${o.weekends || "not set"}`;

function asText(k: Knowledge) {
  const manager = new Map(k.managers.map((m) => [m.id, m.name]));
  return [
    `Time zone: ${k.timezone} (${tzName(k.timezone)}). Times and schedules are in this time zone.`,
    ...(Object.keys(NOTES) as NoteKey[]).filter((n) => k[n].trim() && !PRIVATE_NOTES.includes(n)).map((n) => `${NOTES[n]}:\n${k[n].trim()}`),
    `Managers:\n${k.managers.map((m) => `${m.name}${m.works ? `, works ${m.works}` : ""}`).join("\n")}`,
    `Outlets:\n${k.outlets.map((o) => `${outletText(o)}, manager ${manager.get(o.managerId) ?? "not set"}`).join("\n")}`,
    `Staff needed per shift (the changeover is at ${k.shifts.changeover}):\n${SHIFT_KEYS.map((s) => `${SHIFTS[s]}: ${ROLE_IDS.filter((r) => k.shifts.needs[s][r]).map((r) => `${k.shifts.needs[s][r]} ${ROLES[r].toLowerCase()}`).join(", ")}`).join("\n")}`,
    `Schedule rules: at most ${k.limits.maxHours} hours and ${k.limits.maxDays} days a week each, at least ${k.limits.minRest} hours off between shifts, a ${k.limits.breakMinutes}-minute meal break on shifts of ${k.limits.breakAfter} hours or longer.${k.limits.remindBefore ? ` Staff are reminded ${k.limits.remindBefore} hours before a shift (the evening before for early ones).` : ""}`,
  ].join("\n\n");
}

/**
 * An AI step's instructions with the knowledge base after them. Agents are told to answer "only from the data given",
 * so it's introduced as part of that data. If it can't be read the agent still runs, without it.
 * `owner`: the answer goes to the owner, so it also follows their preferences (never staff-facing text).
 */
export async function withKnowledge(instructions = "", { owner = false } = {}): Promise<string> {
  if (!dbConfigured()) return instructions;
  try {
    const k = await getKnowledge();
    const preferences = owner ? preferenceText(k) : "";
    return `${instructions}\n\nThe restaurant's knowledge base is below. It counts as data given: answer questions about the restaurant from it, and use it as background when it helps. Figures in reports come first. Keep to the format above, and don't guess what it leaves out.\n<knowledge_base>\n${asText(k)}\n</knowledge_base>${preferences ? `\n\n<owner_preferences>\n${preferences}\n</owner_preferences>` : ""}`.trim();
  } catch (e) {
    console.warn("[moncafe] knowledge base not read:", e instanceof Error ? e.message : e);
    return instructions;
  }
}
