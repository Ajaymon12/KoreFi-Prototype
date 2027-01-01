// What an order costs and the message that goes to the supplier with it. Shared by the phone app and the server.
// The prices are the ones in My restaurant → Suppliers, or the starting ones here until somebody saves theirs.
import type { OrderLine } from "./managerPractice";

/** For one case, or one unit of what comes singly. By item name. */
const STARTING_PRICES: Record<string, number> = {
  "Vegetable oil": 38, "Fried shallot": 96, "Fried garlic": 54, "Ground pork": 32, Tofu: 24, Cilantro: 1.5,
  "Thai basil": 9, "Bell pepper": 11, "Thai green chilli": 6, "Raw chicken breast": 112, "Raw chicken thigh": 92,
};
type Item = Pick<OrderLine, "line" | "each">;
/** `price`: the one saved for it, when there is one. null: no price for it. */
export const priceOf = (i: { name: string; price?: number }): number | null => i.price ?? STARTING_PRICES[i.name] ?? null;
export const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
export const totalOf = (lines: { item: Item; n: number }[]) => lines.reduce((sum, { item, n }) => sum + (priceOf(item.line) ?? 0) * n, 0);
/** "2 cases of 12", or "1 unit". */
export const packText = (l: Item, n: number) => (l.each > 1 ? `${n} ${n === 1 ? "case" : "cases"} of ${l.each}` : `${n} ${n === 1 ? l.line.unit : l.line.units}`);

export type OrderMessage = { subject: string; text: string };
export const MAX_SUBJECT = 150;
export const MAX_TEXT = 4000;

/** KoreFi's own wording. The manager can change it before it goes. */
export function draftMessage(o: { outlet: string; restaurant: string; supplier: string; by: string; lines: { item: Item; n: number }[]; date: Date }): OrderMessage {
  const lines = o.lines.map(({ item, n }) => {
    const price = priceOf(item.line);
    return `${item.line.name}, ${packText(item, n)}${price == null ? "" : `: ${money(price * n)}`}`;
  });
  return {
    subject: `Order for ${o.outlet}, ${o.date.toLocaleDateString("en-US", { month: "long", day: "numeric" })}`,
    text: `Hi ${o.supplier},\n\nPlease deliver this order to ${o.restaurant}, ${o.outlet}:\n\n${lines.join("\n")}\n\nOrder total: ${money(totalOf(o.lines))}\n\nPlease reply with the delivery day, or if anything is out of stock.\n\nThank you,\n${o.by}`,
  };
}

/** A message sent to the server, checked. null: there isn't one, or it can't be used. */
export function messageIn(x: unknown): OrderMessage | null {
  const m = x as Partial<OrderMessage> | null | undefined;
  if (typeof m?.subject !== "string" || typeof m.text !== "string") return null;
  const subject = m.subject.replace(/\s+/g, " ").trim();
  const text = m.text.trim();
  return subject && text && subject.length <= MAX_SUBJECT && text.length <= MAX_TEXT ? { subject, text } : null;
}
