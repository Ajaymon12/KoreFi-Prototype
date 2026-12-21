// What the stock-count call sends back to its screen (api/moncafe/count-call → components/moncafe/mobile/CountApp).

/** `odd`: a number waiting for a yes. `unit`: "gallon", or "" for things counted one by one. `pack`: how many in a case. `at`: when it was counted, in order. */
export type CountCallItem = { key: string; name: string; unit: string; units: string; pack: number; group: string; count: number | null; at: number; odd: number | null; said: string; was: number | null };
/**
 * `state`: the count so far, sealed; the phone sends it back with the next turn. `sig` lets `answer` be read aloud.
 * `checking`: everything was read back and needs a yes. `summary`: once the count is over.
 */
export type CountCallReply = { state: string; heard: string; answer: string; sig: string; end: boolean; checking: boolean; done: boolean; outlet: string; person: string; items: CountCallItem[]; summary: { staff: string; manager: string } | null };
