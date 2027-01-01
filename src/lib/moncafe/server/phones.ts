// Which phones get notifications, and telling managers about a shared count. One mc_connections row a phone (piece
// "alert-phone"), so no new table is needed. In memory on a computer without a database. Server only.
import { createHash } from "node:crypto";
import { needsOrder } from "../managerPractice";
import { isLowLine, type OutletStock } from "../stock";
import type { Me } from "../people";
import { db, dbConfigured } from "./db";
import { personBy, PHONE_PIECE } from "./people";
import { push, type Phone, type PushText } from "./push";

/** `name`: the email of whoever is signed in on it. `v`: the phone, so signing up again doesn't add another. */
type Row = { id: string; name: string; created_at: string; meta: Phone & { v: string } };
const MOST = 5;
const idOf = (endpoint: string) => createHash("sha256").update(endpoint).digest("base64url");
const rows = (more: Record<string, string> = {}) => db.select<Row>("mc_connections", { piece: `eq.${PHONE_PIECE}`, order: "created_at.asc", ...more });

export async function forgetPhone(endpoint: string) {
  if (!dbConfigured()) return;
  for (const r of await rows({ "meta->>v": `eq.${idOf(endpoint)}` })) await db.remove("mc_connections", r.id);
}
/** This phone is now theirs, and nobody else's. */
export async function addPhone(email: string, phone: Phone) {
  const v = idOf(phone.endpoint);
  const same = await rows({ "meta->>v": `eq.${v}` });
  if (same.length === 1 && same[0].name === email && same[0].meta.auth === phone.auth) return;
  await db.insert("mc_connections", { piece: PHONE_PIECE, name: email, secret: "", meta: { v, ...phone } });
  for (const r of same) await db.remove("mc_connections", r.id);
  const mine = await rows({ name: `eq.${email}` });
  for (const r of mine.slice(0, Math.max(0, mine.length - MOST))) await db.remove("mc_connections", r.id);
}

async function send(to: Row[], text: PushText, site: string): Promise<number> {
  const done = await Promise.all(
    to.map(async (r) => {
      const how = await push(r.meta, text, site);
      if (how === "gone") await db.remove("mc_connections", r.id);
      return how === "sent";
    }),
  );
  return done.filter(Boolean).length;
}

/** To their own phones, to see that it works. How many got it. */
export const sendTest = async (email: string, site: string) => send(await rows({ name: `eq.${email}` }), { title: "Alerts are on", body: "You’ll hear when staff share a stock count.", tag: "test" }, site);

export function countText(s: OutletStock): PushText {
  const low = s.items.filter(isLowLine).map((i) => i.name.toLowerCase());
  const more = low.length - 3;
  return {
    title: `${s.by.split(" ")[0]} counted ${s.outlet}`,
    body: `${s.counted} of ${s.items.length} items. ${low.length ? `Low: ${low.slice(0, 3).join(", ")}${more > 0 ? ` and ${more} more` : ""}` : needsOrder(s) ? "Nothing is low yet, but there’s an order to check" : "Nothing is low"}`,
    tag: `stock-${s.outlet}`,
    stock: s.outlet,
  };
}
/** Tells the outlet's managers. The count is already saved, so nothing that goes wrong here may reach whoever shared it. */
export async function tellManagers(s: OutletStock, by: Me, site: string): Promise<number> {
  if (!dbConfigured()) return 0;
  try {
    const all = (await rows()).filter((r) => r.name !== by.email);
    // As they are now: someone removed, or moved to another outlet, hears nothing.
    const who = await Promise.all([...new Set(all.map((r) => r.name))].map((email) => personBy(email, Date.now())));
    const told = new Set(who.filter((p) => p?.role === "manager" && p.org.id === by.org.id && (!p.outlets.length || p.outlets.includes(s.outlet))).map((p) => p!.email));
    return await send(all.filter((r) => told.has(r.name)), countText(s), site);
  } catch (e) {
    console.warn("[moncafe] telling managers:", e instanceof Error ? e.message : e);
    return 0;
  }
}
