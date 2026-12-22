// What the stock-count call sends back to its screen (api/moncafe/count-call → components/moncafe/mobile/StaffApp).

import type { Lang } from "./languages";

/** `odd`: a number waiting for a yes. `unit`: "gallon", or "" for things counted one by one. `pack`: how many in a case. `at`: when it was counted, in order. */
export type CountCallItem = { key: string; name: string; unit: string; units: string; pack: number; group: string; count: number | null; at: number; /** What one holds, "10 lb". */ size: string; place: string; odd: number | null; /** Not here today: no number, and not missing. */ na: boolean; /** Fewer than this is low. */ low: number | null; said: string; was: number | null };
/**
 * `state`: the count so far, sealed; the phone sends it back with the next turn. `sig` lets `answer` be read aloud.
 * `listing`: they're saying the list and KoreFi only listens. `asking`: the item the next number is for. `loose`: a number is waiting for its item.
 * `checking`: everything is counted and needs a yes. `summary`: once the count is over.
 */
export type CountCallReply = { state: string; heard: string; answer: string; sig: string; end: boolean; checking: boolean; listing: boolean; /** They were told what's left: "that's all" now finishes without it. */ rest: boolean; asking: string; /** A zone is empty: put zero for what's kept there? */ empty: boolean; /** A second number for something already counted: add it, or change to it? */ again: number | null; /** What they're speaking. `answer` is always English: languages.inLanguage. */ lang: Lang; loose: boolean; done: boolean; outlet: string; person: string; items: CountCallItem[]; /** For the manager, in their own words. */ notes: string[]; summary: { staff: string; manager: string } | null };

/** Has a number, or doesn't need one today. */
export const settled = (i: CountCallItem) => i.count != null || i.na;
/** Counted, and under its minimum. */
export const isLow = (i: CountCallItem) => i.low != null && i.count != null && i.count < i.low;
/** The items by where they're kept, in the list's order. `leftFirst`: what still needs a number comes first. */
export function zonesOf(items: CountCallItem[], leftFirst = false): { zone: string; items: CountCallItem[]; done: boolean }[] {
  const zones = [...new Set(items.map((i) => i.place))].map((zone) => {
    const there = items.filter((i) => i.place === zone);
    return { zone, items: leftFirst ? [...there.filter((i) => !settled(i)), ...there.filter(settled)] : there, done: there.every((i) => settled(i) && i.odd == null) };
  });
  return leftFirst ? [...zones.filter((z) => !z.done), ...zones.filter((z) => z.done)] : zones;
}
