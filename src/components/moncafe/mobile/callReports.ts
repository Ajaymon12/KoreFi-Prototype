// "Something went wrong", from the flag on the stock-count call. Kept on this phone only for now: nobody gets it yet.
import type { Turn } from "./StockCall";

const KEY = "kf-call-reports";
export function keepReport(r: { what: string; outlet: string; last: Turn[] }) {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown[];
    localStorage.setItem(KEY, JSON.stringify([...all, { ...r, at: new Date().toISOString() }].slice(-50)));
  } catch {} // Private browsing, or full.
}
