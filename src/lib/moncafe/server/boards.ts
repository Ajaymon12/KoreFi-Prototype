// The dashboards Kori builds and changes (lib/moncafe/boards), and where they're saved: one mc_connections row each
// (piece "dashboard", the board in `meta`), so they need no new table and everyone in the restaurant has them.
// Server only.
import { BLOCK_IDS, BOARD_APPS, BOARD_OUTLETS, BOARD_WEEKS, TEMPLATES, TEMPLATE_IDS, cleanBoard, fromTemplate, isBoardId, type BlockId, type BoardSpec, type SavedBoard, type TemplateId } from "../boards";
import { DAY, isoDay, lastWeekMonday } from "../time";
import { db } from "./db";
import type { ConnectionRow } from "./engine";
import { payoutCheck, payoutWeeks } from "./payouts";
import type { ChatTool } from "./agent";

export const BOARD_PIECE = "dashboard";
const MOST = 40;

const rows = () => db.select<ConnectionRow>("mc_connections", { piece: `eq.${BOARD_PIECE}`, order: "created_at.asc" });

export async function savedBoards(): Promise<SavedBoard[]> {
  const out = new Map<string, SavedBoard>();
  for (const r of await rows()) {
    const m = r.meta as { id?: string; spec?: unknown; at?: string };
    const spec = cleanBoard(m.spec);
    if (spec && m.id && isBoardId(m.id)) out.set(m.id, { id: m.id, spec, at: m.at ?? r.created_at });
  }
  return [...out.values()];
}

/** Saves a board, or removes it with `spec` null. */
export async function saveBoard(id: string, raw: unknown): Promise<void> {
  if (!isBoardId(id)) throw new Error("There's no dashboard with that id.");
  const all = await rows();
  const mine = all.filter((r) => r.meta.id === id);
  if (raw === null) {
    for (const r of mine) await db.remove("mc_connections", r.id);
    return;
  }
  const spec = cleanBoard(raw);
  if (!spec) throw new Error("That dashboard can't be saved.");
  const meta = { id, spec, at: new Date().toISOString() };
  if (mine[0]) await db.update<ConnectionRow>("mc_connections", mine[0].id, { name: spec.title, meta });
  else {
    if (all.length >= MOST) throw new Error(`KoreFi keeps up to ${MOST} dashboards. Delete one you don't use first.`);
    await db.insert<ConnectionRow>("mc_connections", { piece: BOARD_PIECE, name: spec.title, secret: "", meta });
  }
}

// ───────── Kori's tools ─────────

/** Last week's payouts store by store, as the dashboards show them. */
export function storePayouts(now = new Date()) {
  const week = isoDay(lastWeekMonday(now));
  return payoutWeeks({ from: week, to: week }, now).byStore.map((s) => ({ store: s.outlet, paid: usd(s.paid), sales: usd(s.sales), appsKept: `${s.keptPct.toFixed(1)}%`, change: s.change === null ? null : usd(s.change) }));
}

/** Last week's payout check for Kori. While a report isn't in, only what the Payout check page counts: the same orders to
 *  check and the same money, so the chat and the page never disagree. */
export function payoutAnswer(now = new Date()) {
  const full = payoutCheck(now);
  const page = payoutWeeks({ from: full.week, to: full.week }, now);
  const late = page.uploads.filter((u) => u.missing.length).map((u) => u.source);
  const byStore = storePayouts(now);
  if (!late.length) return { ...full, byStore };
  const problems = new Map<string, { outlet: string; app: string; title: string; detail: string; orders: number; orderIds: string[] }>();
  for (const o of page.orders) {
    const key = [o.outlet, o.app, o.title, o.detail].join("|");
    const p = problems.get(key) ?? { outlet: o.outlet, app: o.app, title: o.title, detail: o.detail, orders: 0, orderIds: [] };
    problems.set(key, { ...p, orders: p.orders + 1, orderIds: [...p.orderIds, o.id] });
  }
  const checked = page.byApp.reduce((n, a) => n + a.checked, 0);
  return {
    week: full.week,
    label: full.label,
    notUploadedYet: late,
    orders: { checked, checkOut: checked - page.orders.length, toCheck: page.orders.length },
    totals: page.totals,
    byApp: page.byApp,
    byStore,
    problems: [...problems.values()].sort((a, b) => b.orders - a.orders),
    differences: late.includes("POS") ? [] : full.differences.filter((d) => !late.includes(d.app)),
    bank: full.bank,
    note: `${full.note} These reports aren't all in yet: ${late.join(", ")}. Every figure here leaves out what's missing, as the Payout check page does. Say so in a few words.`,
  };
}

const usd = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;

/** What the board shows, for Kori to talk about: the same figures the page draws. */
export function boardFigures(spec: BoardSpec, now = new Date()) {
  const last = lastWeekMonday(now);
  const r = payoutWeeks({ from: isoDay(last - (spec.weeks - 1) * 7 * DAY), to: isoDay(last), apps: spec.apps, outlets: spec.outlets }, now);
  const missing = [...new Set(r.uploads.filter((u) => u.missing.length).map((u) => `${u.source} (${u.label})`))];
  const top = r.byStore[0];
  const low = r.byStore.at(-1);
  return {
    title: spec.title,
    covers: { weeks: r.label, apps: spec.apps.length ? spec.apps : "all apps", outlets: spec.outlets.length ? spec.outlets : "all outlets" },
    parts: spec.blocks,
    paid: r.totals && usd(r.totals.paid),
    appSales: r.totals && usd(r.totals.sales),
    appsKept: r.totals && `${r.totals.keptPct.toFixed(1)}%`,
    changeFromBefore: r.change && usd(r.change.amount),
    ordersToCheck: r.orders.length,
    byApp: r.byApp.map((a) => ({ app: a.app, paid: a.money && usd(a.money.paid), kept: a.money && `${a.money.keptPct.toFixed(1)}%` })),
    ...(r.totals && top && low && { paidMost: { store: top.outlet, paid: usd(top.paid) }, paidLeast: { store: low.outlet, paid: usd(low.paid) } }),
    ...(missing.length && { notUploadedYet: missing }),
  };
}

const pick = (v: unknown, all: readonly string[], what: string): string[] => {
  const asked = (Array.isArray(v) ? v : []).map((x) => String(x).trim()).filter(Boolean);
  if (asked.some((x) => /^all\b/i.test(x))) return [];
  return asked.map((x) => {
    const hit = all.find((o) => o.toLowerCase() === x.toLowerCase()) ?? all.find((o) => o.toLowerCase().includes(x.toLowerCase()));
    if (!hit) throw new Error(`There's no ${what} called ${x}. They are: ${all.join(", ")}.`);
    return hit;
  });
};
const FILTERS = {
  apps: { type: "array", items: { type: "string", enum: ["all", ...BOARD_APPS] }, description: "Only these apps. Leave out unless the owner named some." },
  outlets: { type: "array", items: { type: "string" }, description: `Only these outlets (${BOARD_OUTLETS.join(", ")}), or ["all"]. Leave out unless the owner named some.` },
  weeks: { type: "integer", minimum: 1, maximum: BOARD_WEEKS, description: "How many weeks, up to last week. Leave out unless the owner said." },
};

export function buildTool(onBuilt: (s: BoardSpec) => void): ChatTool {
  return {
    name: "build_dashboard",
    description: `Build a dashboard the owner asked for, from a template, and open it beside the chat. It can only show delivery payouts: what the apps paid, what they kept, and orders that don't match the POS. Templates: ${TEMPLATE_IDS.map((t) => `${t} (${TEMPLATES[t].about})`).join("; ")}. Returns the figures it shows.`,
    parameters: {
      type: "object",
      properties: { template: { type: "string", enum: TEMPLATE_IDS }, title: { type: "string", description: "Two to four plain words, e.g. Paid by store." }, ...FILTERS, add_parts: { type: "array", items: { type: "string", enum: BLOCK_IDS }, description: "Parts to add to the template's own, only if asked for." } },
      required: ["template", "title"],
    },
    run: async (a) => {
      if (!TEMPLATE_IDS.includes(a.template as TemplateId)) throw new Error(`Pick one of these templates: ${TEMPLATE_IDS.join(", ")}.`);
      const base = fromTemplate(a.template as TemplateId);
      const spec = cleanBoard({ ...base, title: a.title, weeks: a.weeks ?? base.weeks, apps: pick(a.apps, BOARD_APPS, "app"), outlets: pick(a.outlets, BOARD_OUTLETS, "outlet"), blocks: [...base.blocks, ...(Array.isArray(a.add_parts) ? a.add_parts : [])] })!;
      const figures = boardFigures(spec);
      onBuilt(spec);
      return { built: true, ...figures };
    },
  };
}

export function changeTool(now: BoardSpec, asked: string, onChanged: (s: BoardSpec) => void): ChatTool {
  let spec = now;
  // Other people use the same dashboard: it keeps its name unless the owner's own words are about the name.
  const rename = /\b(re)?nam(e|ed|ing)\b|\btitled?\b|\bcall(ed)?\b/i.test(asked);
  return {
    name: "change_dashboard",
    description: `Change the dashboard open beside the chat: which apps, outlets and weeks it covers, its name, and which parts it shows. Give only what changes. It has: ${JSON.stringify(now)}. Parts it can show: ${BLOCK_IDS.join(", ")}. Returns the new figures.`,
    parameters: {
      type: "object",
      properties: {
        ...FILTERS,
        title: { type: "string", description: "A new name, only when the owner asked to rename it." },
        show: { type: "array", items: { type: "string", enum: BLOCK_IDS } },
        hide: { type: "array", items: { type: "string", enum: BLOCK_IDS } },
        first: { type: "string", enum: BLOCK_IDS, description: "The part to move to the top." },
      },
    },
    run: async (a) => {
      const hide = (Array.isArray(a.hide) ? a.hide : []) as BlockId[];
      let blocks = [...new Set([...spec.blocks, ...((Array.isArray(a.show) ? a.show : []) as BlockId[])])].filter((b) => !hide.includes(b));
      if (a.first) blocks = [a.first as BlockId, ...blocks.filter((b) => b !== a.first)];
      if (!blocks.length) throw new Error("A dashboard needs at least one part.");
      spec = cleanBoard({ ...spec, blocks, ...(a.title && rename ? { title: a.title } : {}), ...(a.weeks ? { weeks: a.weeks } : {}), ...(a.apps ? { apps: pick(a.apps, BOARD_APPS, "app") } : {}), ...(a.outlets ? { outlets: pick(a.outlets, BOARD_OUTLETS, "outlet") } : {}) })!;
      const figures = boardFigures(spec);
      onChanged(spec);
      return { showing: true, saved: false, ...figures };
    },
  };
}
