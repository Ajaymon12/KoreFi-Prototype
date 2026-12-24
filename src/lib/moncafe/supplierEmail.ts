// The email a supplier gets for an order a manager approved from a phone count. For now it's only shown in the demo's
// supplier inbox (/supplier-inbox); nothing sends it.
import type { StockOrder } from "./stock";

export type SupplierEmail = { id: string; outlet: string; supplier: string; at: string; subject: string; hello: string; intro: string; lines: { name: string; amount: string }[]; approved: string; bye: string; /** The manager's message, shown instead of the rest. */ text?: string };

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
const count = (n: number) => `${n} ${n === 1 ? "item" : "items"}`;

/** One email for each supplier in the order. */
export function supplierEmails(outlet: string, order: StockOrder, restaurant: string): SupplierEmail[] {
  const suppliers = [...new Set(order.lines.map((l) => l.supplier))];
  return suppliers.map((supplier) => {
    const lines = order.lines.filter((l) => l.supplier === supplier).map(({ name, amount }) => ({ name, amount }));
    return {
      id: `${order.id}|${supplier}`,
      outlet,
      supplier,
      at: order.at,
      subject: order.message?.subject ?? `Order from ${restaurant}, ${outlet}: ${count(lines.length)}`,
      text: order.message?.text,
      hello: `Hi ${supplier},`,
      intro: `Please send this order to ${restaurant}, ${outlet}.`,
      lines,
      approved: `Approved by ${order.by} on ${day(order.at)}.`,
      bye: "Please reply with the delivery day, or if anything is out of stock.",
    };
  });
}
