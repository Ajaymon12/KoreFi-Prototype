// Dashboards made of parts. A board says which parts it has, in what order, and what they cover; the page
// (components/moncafe/board) draws it from the payout figures. Payout check is the first template. Kori builds new ones
// from a template and changes them (server/boards), so a board only ever holds choices, never figures.
import { MONCAFE_STORES } from "./outlets";

export const BOARD_APPS = ["DoorDash", "Uber Eats", "Grubhub"] as const;
export const BOARD_OUTLETS = MONCAFE_STORES.map((o) => o.name);
/** The most weeks a board covers. */
export const BOARD_WEEKS = 12;

export const BLOCKS = {
  paid: "What you were paid",
  figures: "Key figures",
  orders: "Orders to check",
  apps: "By app",
  stores: "By store",
  weeks: "By week",
} as const;
export type BlockId = keyof typeof BLOCKS;
export const BLOCK_IDS = Object.keys(BLOCKS) as BlockId[];

/** `about`: one line for the owner. `ask`: what picking it says to Kori. */
export const TEMPLATES = {
  "payout-check": { title: "Payout check", about: "What the apps paid, and the orders that don't match your POS", ask: "Build me a payout check dashboard", weeks: 1, blocks: ["paid", "figures", "orders", "apps"] },
  "by-store": { title: "Paid by store", about: "What the apps paid each store, most first", ask: "Build me a dashboard of what the apps paid each store", weeks: 1, blocks: ["paid", "figures", "stores"] },
  "by-app": { title: "Paid by app", about: "What each app took and what it paid", ask: "Build me a dashboard that compares the delivery apps", weeks: 1, blocks: ["paid", "figures", "apps"] },
  "by-week": { title: "Paid by week", about: "What the apps paid, week by week", ask: "Build me a dashboard of what the apps paid each week", weeks: 12, blocks: ["paid", "figures", "weeks"] },
} as const satisfies Record<string, { title: string; about: string; ask: string; weeks: number; blocks: BlockId[] }>;
export type TemplateId = keyof typeof TEMPLATES;
export const TEMPLATE_IDS = Object.keys(TEMPLATES) as TemplateId[];

/** `weeks`: how many, up to last week. Empty `apps` or `outlets` means all. */
export type BoardSpec = { template: TemplateId; title: string; weeks: number; apps: string[]; outlets: string[]; blocks: BlockId[] };
/** A saved board. The built-in Payout check is saved under its own id once a change to it is kept. */
export type SavedBoard = { id: string; spec: BoardSpec; at: string };

export const PAYOUT_BOARD = "dash-payouts";
/** Boards Kori built, as opposed to a built-in one it changed. */
export const isBuiltBoard = (id: string) => /^board-[a-z0-9-]{1,60}$/.test(id);
export const isBoardId = (id: string) => id === PAYOUT_BOARD || isBuiltBoard(id);

const texts = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
const known = <T extends string>(v: unknown, all: readonly T[]): T[] => all.filter((x) => texts(v).includes(x));
/** All of them is the same as no choice. */
const some = <T extends string>(xs: T[], all: readonly T[]) => (xs.length === all.length ? [] : xs);

export function fromTemplate(template: TemplateId, more: Partial<BoardSpec> = {}): BoardSpec {
  const t = TEMPLATES[template];
  return { template, title: t.title, weeks: t.weeks, apps: [], outlets: [], blocks: [...t.blocks], ...more };
}

/** Whatever came in (the browser, storage, the model) as a board that can be drawn, or null. */
export function cleanBoard(raw: unknown): BoardSpec | null {
  const r = raw as Partial<Record<keyof BoardSpec, unknown>> | null;
  if (!r || typeof r !== "object" || !TEMPLATE_IDS.includes(r.template as TemplateId)) return null;
  const blocks = [...new Set(texts(r.blocks))].filter((b): b is BlockId => BLOCK_IDS.includes(b as BlockId));
  const base = fromTemplate(r.template as TemplateId);
  return {
    ...base,
    title: String(r.title ?? "").replace(/\s+/g, " ").trim().slice(0, 60) || base.title,
    weeks: Math.min(BOARD_WEEKS, Math.max(1, Math.round(Number(r.weeks)) || base.weeks)),
    apps: some(known(r.apps, BOARD_APPS), BOARD_APPS),
    outlets: some(known(r.outlets, BOARD_OUTLETS), BOARD_OUTLETS),
    blocks: blocks.length ? blocks : base.blocks,
  };
}

export const sameBoard = (a?: BoardSpec, b?: BoardSpec) => !!a && !!b && JSON.stringify(cleanBoard(a)) === JSON.stringify(cleanBoard(b));

const list = (xs: string[], all: string) => (xs.length ? xs.join(", ") : all);
const weeksText = (n: number) => (n === 1 ? "Last week" : `Last ${n} weeks`);
/** "Last week · All apps · Gurnee" */
export const boardScope = (s: BoardSpec) => [weeksText(s.weeks), list(s.apps, "All apps"), list(s.outlets, "All outlets")].join(" · ");
export type BoardChange = { label: string; from: string; to: string };
/** What differs, for the change card: "Apps: All apps › DoorDash". */
export function boardChanges(a: BoardSpec, b: BoardSpec): BoardChange[] {
  const out: BoardChange[] = [];
  const put = (label: string, from: string, to: string) => from !== to && out.push({ label, from, to });
  put("Name", a.title, b.title);
  put("Weeks", weeksText(a.weeks), weeksText(b.weeks));
  put("Apps", list(a.apps, "All apps"), list(b.apps, "All apps"));
  put("Outlets", list(a.outlets, "All outlets"), list(b.outlets, "All outlets"));
  for (const x of b.blocks) if (!a.blocks.includes(x)) out.push({ label: BLOCKS[x], from: "Hidden", to: "Shown" });
  for (const x of a.blocks) if (!b.blocks.includes(x)) out.push({ label: BLOCKS[x], from: "Shown", to: "Hidden" });
  const both = (s: BoardSpec, o: BoardSpec) => s.blocks.filter((x) => o.blocks.includes(x));
  if (both(a, b).join() !== both(b, a).join()) out.push({ label: "First", from: BLOCKS[a.blocks[0]], to: BLOCKS[b.blocks[0]] });
  return out;
}
