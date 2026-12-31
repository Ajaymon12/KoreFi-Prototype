// What a customer's Payout and Chargeback agents work out each week from their stores' payout reports
// (lib/moncafe/storePayouts). Plain code, no AI, so every figure traces back to a report. Money comes in as cents.
import { PAYOUT_APPS, PAYOUT_LIMIT, addUp, dayRange, payoutShare, underLimit, weeksIn, type PayoutLine, type StorePayouts } from "./storePayouts";

const usd = (cents: number) => `$${Math.round(Math.abs(cents) / 100).toLocaleString("en-US")}`;
const pct = (p: number | null) => (p === null ? "no sales" : `${(p * 100).toFixed(1)}%`);
const LIMIT = `${PAYOUT_LIMIT * 100}%`;
const list = (all: string[], max = 4) => (all.length > max ? `${all.slice(0, max).join(", ")} and ${all.length - max} more` : all.join(", "));

/** The last whole week (Monday to Sunday) the reports cover, and the one before when there is one. */
function lastWeeks(data: StorePayouts) {
  const weeks = weeksIn(data.from, data.to);
  const week = weeks.at(-1);
  if (!week) throw new Error("The payout reports don't cover a full week yet.");
  const of = (w?: { from: string; to: string }) => (w ? data.lines.filter((l) => l.date >= w.from && l.date <= w.to) : []);
  return { week, name: dayRange(week.from, week.to), now: of(week), was: of(weeks.at(-2)) };
}
const byStore = (lines: PayoutLine[]) => Map.groupBy(lines, (l) => l.store);

/** Payout %: overall, by store and by app, and the store that fell the most since the week before. */
export function weeklyPayouts(data: StorePayouts) {
  const { week, name, now, was } = lastWeeks(data);
  const [all, before] = [addUp(now), addUp(was)];
  const old = byStore(was);
  const stores = [...byStore(now)]
    .map(([store, ls]) => {
      const [s, prev] = [addUp(ls), payoutShare(addUp(old.get(store) ?? []))];
      const share = payoutShare(s);
      return { store, share, prev, sales: s.sales, paid: s.paid, change: share !== null && prev !== null ? share - prev : null };
    })
    .filter((s) => s.share !== null)
    .sort((a, b) => a.share! - b.share!);
  const low = stores.filter((s) => underLimit(s.share));
  const drop = stores.filter((s) => (s.change ?? 0) <= -0.0005).sort((a, b) => a.change! - b.change!)[0];
  const points = (n: number) => `${Math.abs(n * 100).toFixed(1)} points`;
  const share = payoutShare(all);
  const prev = payoutShare(before);
  const moved = share === null || prev === null ? "" : Math.abs(share - prev) < 0.0005 ? ", the same as the week before" : `, ${share > prev ? "up" : "down"} ${points(share - prev)} from the week before`;
  const lowText = low.length ? `${low.length} of ${stores.length} stores ${low.length === 1 ? "was" : "were"} under ${LIMIT}: ${list(low.map((s) => `${s.store} (${pct(s.share)})`))}.` : `No store was under ${LIMIT}.`;
  const dropText = drop ? `Biggest drop: ${drop.store}, down ${points(drop.change!)} to ${pct(drop.share)}.` : "";
  return {
    week: name,
    from: week.from,
    to: week.to,
    payout: pct(share),
    stores: stores.map((s) => ({ store: s.store, payout: pct(s.share), weekBefore: s.prev === null ? "no report" : pct(s.prev), sales: usd(s.sales), paid: usd(s.paid) })),
    apps: PAYOUT_APPS.map((app) => ({ app, s: addUp(now.filter((l) => l.app === app)) })).filter((a) => a.s.sales > 0).map((a) => ({ app: a.app, payout: pct(payoutShare(a.s)) })),
    summary: [`${name}: your stores were paid ${pct(share)} of delivery sales (${usd(all.paid)} of ${usd(all.sales)})${moved}.`, lowText, dropText].filter(Boolean).join(" "),
  };
}

/** Error charges and refunds, less anything won back: overall, by app and by store. The reports kept don't say which items or why. */
export function weeklyErrors(data: StorePayouts) {
  const { week, name, now, was } = lastWeeks(data);
  const cost = (ls: PayoutLine[]) => 0 - addUp(ls).refunds;
  const [all, before] = [cost(now), cost(was)];
  const sales = addUp(now).sales;
  const said = (n: number) => (n < 0 ? `${usd(n)} back` : usd(n));
  const rank = <T extends string>(groups: Map<T, PayoutLine[]>) => [...groups].map(([id, ls]) => ({ id, cost: cost(ls), sales: addUp(ls).sales })).sort((a, b) => b.cost - a.cost);
  const stores = rank(byStore(now));
  const apps = rank(Map.groupBy(now, (l) => l.app));
  const top = stores.filter((s) => s.cost >= 50).slice(0, 3);
  const moved = !was.length ? "" : usd(all) === usd(before) ? ", the same as the week before" : `, ${usd(all - before)} ${all > before ? "more" : "less"} than the week before`;
  const head = all >= 50 ? `error charges and refunds cost you ${usd(all)}${sales > 0 ? ` ($${(all / sales * 100).toFixed(2)} of every $100 in sales)` : ""}${moved}.` : all <= -50 ? `the apps gave back ${usd(all)} more than they charged for errors.` : "the apps charged you nothing for errors.";
  return {
    week: name,
    from: week.from,
    to: week.to,
    cost: said(all),
    stores: stores.map((s) => ({ store: s.id, cost: said(s.cost), perHundred: s.sales > 0 ? `$${((s.cost / s.sales) * 100).toFixed(2)}` : "no sales" })),
    apps: apps.map((a) => ({ app: a.id, cost: said(a.cost) })),
    summary: [`${name}: ${head}`, top.length ? `Highest: ${top.map((s) => `${s.id} (${usd(s.cost)})`).join(", ")}.` : "", apps[0] && apps[0].cost >= 50 && apps.length > 1 ? `Most came from ${apps[0].id} (${usd(apps[0].cost)}).` : ""].filter(Boolean).join(" "),
  };
}
