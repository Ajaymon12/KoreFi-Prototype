// The suppliers (My restaurant → Suppliers): where orders are emailed and what things cost, and emailing an order a manager approved, from the
// restaurant's connected Gmail (server/gmail). One mc_connections row a supplier (piece "vendor-email"). Server only.
import { DEFAULT_DELIVERY, deliveryIn, MAX_NOTICE, type Delivery } from "../delivery";
import { unitName } from "../inventory";
import { priceOf } from "../orderMessage";
import type { StockOrder } from "../stock";
import { COUNT_ITEMS } from "../stockList";
import type { Vendor } from "../vendors";
import { db, dbConfigured } from "./db";
import { GmailError, isAddress, sendGmail } from "./gmail";
import { VENDOR_PIECE } from "./people";

type Meta = { email: string; prices?: Record<string, number>; delivery?: Delivery; by: string; at: string };
type Row = { id: string; name: string; meta: Meta };
const NAMES = [...new Set(COUNT_ITEMS.map((i) => i.supplier).filter((s): s is string => !!s))];
const rows = (more: Record<string, string> = {}) => db.select<Row>("mc_connections", { piece: `eq.${VENDOR_PIECE}`, order: "created_at.desc", ...more });

/** For a person to read. */
export class VendorError extends Error {}

const asVendor = (name: string, m?: Meta): Vendor => ({
  name,
  usual: NAMES.includes(name),
  email: m?.email ?? "",
  checked: !!m?.prices,
  delivery: m?.delivery ?? null,
  items: COUNT_ITEMS.map((i) => ({ name: i.name, per: i.pack > 1 ? `case of ${i.pack}` : unitName(i, 1), price: priceOf({ name: i.name, price: m?.prices?.[i.name] }) ?? 0 })),
});
/** The ones the stock list names, then the ones people added. */
export async function listVendors(): Promise<Vendor[]> {
  const saved = (await rows()).reverse();
  return [...NAMES.map((name) => asVendor(name, saved.find((r) => r.name === name)?.meta)), ...saved.filter((r) => !NAMES.includes(r.name)).map((r) => asVendor(r.name, r.meta))];
}

/** From the usual vendors: each item's price, by item name, and when each vendor delivers. Without a database, or when it can't be read, the starting ones are used. */
export async function usualTerms(): Promise<{ prices: Record<string, number>; deliveries: Record<string, Delivery> }> {
  let saved: Row[] = [];
  try {
    if (dbConfigured()) saved = await rows();
  } catch (e) {
    console.warn("[moncafe] vendor terms:", e instanceof Error ? e.message : e);
  }
  const of = (name: string) => saved.find((r) => r.name === name)?.meta;
  return {
    prices: Object.fromEntries(COUNT_ITEMS.flatMap((i) => {
      const price = of(i.supplier)?.prices?.[i.name];
      return price == null ? [] : [[i.name, price]];
    })),
    deliveries: Object.fromEntries(NAMES.map((n) => [n, of(n)?.delivery ?? DEFAULT_DELIVERY])),
  };
}

/** What one vendor charges and when it delivers. null: it isn't on the list. */
export async function termsAt(vendor: string): Promise<{ prices: Record<string, number>; delivery: Delivery } | null> {
  const v = dbConfigured() ? (await listVendors()).find((x) => x.name === vendor) : NAMES.includes(vendor) ? asVendor(vendor) : undefined;
  return v ? { prices: Object.fromEntries(v.items.map((i) => [i.name, i.price])), delivery: v.delivery ?? DEFAULT_DELIVERY } : null;
}

const checkEmail = (email: string) => {
  if (email && (email.length > 200 || !isAddress(email))) throw new VendorError("That doesn't look like an email address.");
};
const MOST = 30;

/** A new one, at the starting prices. */
export async function addVendor(name: string, email: string, by: string): Promise<void> {
  checkEmail(email);
  if (!name || name.length > 60) throw new VendorError("Give the vendor a name of up to 60 letters.");
  const all = await listVendors();
  if (all.some((v) => v.name.toLowerCase() === name.toLowerCase())) throw new VendorError(`${name} is on the list already.`);
  if (all.length >= MOST) throw new VendorError(`The list holds ${MOST} vendors. Remove one first.`);
  await db.insert("mc_connections", { piece: VENDOR_PIECE, name, secret: "", meta: { email, by, at: new Date().toISOString() } satisfies Meta });
}

/** `email` "": orders aren't emailed. `prices`: by item name. `delivery` left out: it stays as it was. */
export async function saveVendor(name: string, v: { email: string; prices: Record<string, unknown>; delivery?: unknown }, by: string): Promise<void> {
  const [was] = await rows({ name: `eq.${name}`, limit: "1" });
  if (!was && !NAMES.includes(name)) throw new VendorError("That vendor isn't on the list any more.");
  checkEmail(v.email);
  const prices: Record<string, number> = {};
  for (const { name: item } of COUNT_ITEMS) {
    const p = v.prices[item];
    if (typeof p !== "number" || !Number.isFinite(p) || p < 0 || p > 100_000) throw new VendorError(`Check the price of ${item.toLowerCase()}.`);
    prices[item] = Math.round(p * 100) / 100;
  }
  const delivery = v.delivery === undefined ? was?.meta.delivery : deliveryIn(v.delivery);
  if (delivery === null) throw new VendorError(`Pick the delivery days, and a number of days from 0 to ${MAX_NOTICE}.`);
  const meta: Meta = { email: v.email, prices, ...(delivery && { delivery }), by, at: new Date().toISOString() };
  if (was) await db.update("mc_connections", was.id, { meta });
  else await db.insert("mc_connections", { piece: VENDOR_PIECE, name, secret: "", meta });
}

export async function removeVendor(name: string): Promise<void> {
  if (NAMES.includes(name)) throw new VendorError(`${name} supplies items on your stock list, so it stays.`);
  for (const r of await rows({ name: `eq.${name}` })) await db.remove("mc_connections", r.id);
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Emails the manager's message to the supplier. null: there's no address or no Gmail, so nothing was tried. The order is
 *  approved already, so this never throws. */
export async function emailOrder(outlet: string, order: StockOrder): Promise<StockOrder["email"] | null> {
  // One message has the whole order in it, so it can only go to one supplier.
  const names = [...new Set(order.lines.map((l) => l.supplier))];
  if (!dbConfigured() || !order.message || names.length !== 1) return null;
  let to = "";
  try {
    to = (await rows({ name: `eq.${names[0]}`, limit: "1" }))[0]?.meta.email ?? "";
    if (!to) return null;
    const { subject, text } = order.message;
    const html = `<!doctype html><html><body style="margin:0;padding:16px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:22px;color:#1a1a1a">${esc(text).replace(/\r?\n/g, "<br>")}</body></html>`;
    return (await sendGmail({ to: [to], subject, text, html }, `Order, ${outlet}`)) === "sent" ? { to, ok: true } : null;
  } catch (e) {
    if (!(e instanceof GmailError)) console.warn("[moncafe] emailing the order:", e instanceof Error ? e.message : e);
    return to ? { to, ok: false } : null;
  }
}
