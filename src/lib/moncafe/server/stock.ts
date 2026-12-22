// Each outlet's stock, updated when staff share a count. Kept as one mc_connections row an outlet (piece "stock-now"), so
// no new table is needed. On a developer's computer without a database it's kept in memory until the app restarts.
// Apart from the Inventory agent's own counts (server/inventory): sharing one doesn't order anything. Server only.
import { randomUUID } from "node:crypto";
import { unitName } from "../inventory";
import type { OutletStock } from "../stock";
import { db, dbConfigured } from "./db";
import type { StockCount } from "./inventory";
import { STOCK_PIECE } from "./people";

/** `v` changes on every save, so two people sharing at once can't undo each other. */
type Row = { id: string; name: string; meta: { v: string; stock: OutletStock } };
const g = globalThis as unknown as { __kfStock?: Map<string, OutletStock> };
const memory = (g.__kfStock ??= new Map());
const rows = (more: Record<string, string> = {}) => db.select<Row>("mc_connections", { piece: `eq.${STOCK_PIECE}`, order: "created_at.asc", ...more });

/** The stock after this count: its numbers replace the old ones, and what it left out keeps the number it had. */
export function withCount(old: OutletStock | null, c: StockCount, by: string, at: string): OutletStock {
  const again = old?.id === c.id;
  return {
    outlet: c.outlet,
    id: c.id,
    by,
    at,
    counted: c.items.filter((i) => i.key in c.counts || i.key in (c.na ?? {})).length,
    notes: c.notes ?? [],
    items: c.items.map((i) => {
      const had = old?.items.find((x) => x.key === i.key);
      const counted = i.key in c.counts;
      // Sharing the same count again only corrects it: the number before is still the one from the count before.
      const was = !counted || (again && had?.at === old!.at) ? (had?.was ?? null) : (had?.count ?? null);
      return { key: i.key, name: i.name, unit: unitName(i, 1), units: unitName(i), place: i.place ?? "", low: i.low ?? null, count: counted ? c.counts[i.key] : (had?.count ?? null), at: counted ? at : (had?.at ?? ""), was, na: i.key in (c.na ?? {}) };
    }),
  };
}

export async function shareCount(c: StockCount, by: string, now: Date): Promise<OutletStock> {
  const at = now.toISOString();
  if (!dbConfigured()) {
    const stock = withCount(memory.get(c.outlet) ?? null, c, by, at);
    memory.set(c.outlet, stock);
    return stock;
  }
  for (let i = 0; i < 4; i++) {
    const [row] = await rows({ name: `eq.${c.outlet}`, limit: "1" });
    const stock = withCount(row?.meta.stock ?? null, c, by, at);
    const meta = { v: randomUUID(), stock };
    if (!row) {
      await db.insert("mc_connections", { piece: STOCK_PIECE, name: c.outlet, secret: "", meta });
      return stock;
    }
    if ((await db.updateWhere("mc_connections", { id: `eq.${row.id}`, "meta->>v": `eq.${row.meta.v}` }, { meta })).length) return stock;
  }
  throw new Error("Someone else is sharing a count right now.");
}

/** Every outlet's stock, the newest count first. `outlets`: only these; empty: all. */
export async function stockNow(outlets: string[]): Promise<OutletStock[]> {
  const all = dbConfigured() ? (await rows()).map((r) => r.meta.stock) : [...memory.values()];
  return all.filter((s) => !outlets.length || outlets.includes(s.outlet)).sort((a, b) => b.at.localeCompare(a.at));
}
