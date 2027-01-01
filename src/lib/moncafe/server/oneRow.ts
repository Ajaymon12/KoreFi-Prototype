// Something KoreFi keeps whole as one mc_connections row (the menu, the stock list), so it needs no new table.
// Server only.
import { db } from "./db";
import type { ConnectionRow } from "./engine";

export async function readRow(piece: string): Promise<ConnectionRow | undefined> {
  return (await db.select<ConnectionRow>("mc_connections", { piece: `eq.${piece}`, order: "created_at.asc", limit: "1" }))[0];
}

/** Saves what `next` makes of the row's meta (undefined: nothing saved yet). Counts only if nobody else saved since it
 *  was read; made again on top of theirs if they did. Null: they kept saving, so try later. */
export async function writeRow<T extends object>(piece: string, name: string, next: (meta: unknown) => T | Promise<T>): Promise<T | null> {
  for (let tries = 0; tries < 6; tries++) {
    const old = await readRow(piece);
    const value = await next(old?.meta);
    const meta = { ...value, v: crypto.randomUUID() };
    if (old) {
      const was = (old.meta as { v?: string }).v;
      if (!(await db.updateWhere("mc_connections", { id: `eq.${old.id}`, "meta->>v": was ? `eq.${was}` : "is.null" }, { meta })).length) continue;
    } else {
      const made = await db.insert<ConnectionRow>("mc_connections", { piece, name, secret: "", meta });
      if ((await readRow(piece))?.id !== made.id) {
        await db.remove("mc_connections", made.id);
        continue;
      }
    }
    return value;
  }
  return null;
}
