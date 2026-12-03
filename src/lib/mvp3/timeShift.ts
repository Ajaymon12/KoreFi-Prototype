import { LAST, WEEKS } from "@/components/finance/PnlStory";
import type { Chargeback } from "@/lib/finance/chargebacks";
import { DAY, shiftFor, shiftIso, weekLabel } from "@/lib/moncafe/time";

// Mon' Cafe lives in the present (lib/moncafe/time): its chargebacks are the demo's rows moved forward so the last
// closed week is last Monday–Sunday. Set per account by AgentsProvider (0 for every other restaurant), and read by
// the Chargebacks dashboard (lib/mvp3/dashboards, ChargebackTransactions) so it names the same weeks as the agent.

let by = 0;
export function setTimeShift(on: boolean) {
  by = on ? shiftFor(WEEKS[LAST].start) : 0;
}
export const timeShift = () => by;

/** A chargeback with its dates moved. */
export const shiftRow = (c: Chargeback): Chargeback => (by ? { ...c, date: shiftIso(c.date, by)!, decided: shiftIso(c.decided, by), windowCloses: shiftIso(c.windowCloses, by) } : c);

/** Week i's label ("Nov 23–29" when moved, else the timeline's own). */
export const shiftedLabel = (i: number) => (by ? weekLabel(WEEKS[i].start.getTime() + by) : WEEKS[i].label);

/** The timeline with moved starts and labels, for date pickers. */
export const shiftedWeeks = () => (by ? WEEKS.map((w, i) => ({ ...w, start: new Date(w.start.getTime() + by), label: shiftedLabel(i) })) : WEEKS);

/** The last day of the last closed week, as an ISO date. */
export const asOfIso = () => new Date(WEEKS[LAST].start.getTime() + by + 6 * DAY).toISOString().slice(0, 10);
