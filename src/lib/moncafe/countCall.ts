// What the stock-count call sends back to its screen (api/moncafe/count-call → components/moncafe/mobile/StaffApp).

import type { Lang } from "./languages";

/** `odd`: a number waiting for a yes. `unit`: "gallon", or "" for things counted one by one. `pack`: how many in a case. `at`: when it was counted, in order. */
export type CountCallItem = { key: string; name: string; unit: string; units: string; pack: number; group: string; count: number | null; at: number; /** What one holds, "10 lb". */ size: string; place: string; odd: number | null; said: string; was: number | null };
/**
 * `state`: the count so far, sealed; the phone sends it back with the next turn. `sig` lets `answer` be read aloud.
 * `listing`: they're saying the list and KoreFi only listens. `asking`: the item the next number is for. `loose`: a number is waiting for its item.
 * `checking`: everything is counted and needs a yes. `summary`: once the count is over.
 */
export type CountCallReply = { state: string; heard: string; answer: string; sig: string; end: boolean; checking: boolean; listing: boolean; /** They were told what's left: "that's all" now finishes without it. */ rest: boolean; asking: string; /** A second number for something already counted: add it, or change to it? */ again: number | null; /** What they're speaking. `answer` is always English: languages.inLanguage. */ lang: Lang; loose: boolean; done: boolean; outlet: string; person: string; items: CountCallItem[]; summary: { staff: string; manager: string } | null };
