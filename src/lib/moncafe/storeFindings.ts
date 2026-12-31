// What a customer's payout reports show beyond each week's totals: things to ask the apps about, small charges, checks
// that matched, sales against usual, and an offer's weeks against the weeks around it. Plain code, no AI. Cents.
import { addOffers, addUp, dayRange, daysIn, plusDays, weeksIn, type PayoutLine, type StorePayouts } from "./storePayouts";
import { cheaperRate, holiday } from "./storeReports";

const usd = (cents: number) => `$${Math.round(Math.abs(cents) / 100).toLocaleString("en-US")}`;
const usd2 = (cents: number) => `${cents < 0 ? "−" : ""}$${(Math.abs(cents) / 100).toFixed(2)}`;
const daysOf = (from: string, to: string) => Array.from({ length: daysIn(from, to) }, (_, i) => plusDays(from, i));
const sum = <T,>(xs: T[], of: (x: T) => number) => xs.reduce((n, x) => n + of(x), 0);

type FreeItem = { orders: number; sales: number; paid: number; cost: number; funded: number; fee: number };
/** Uber Eats orders with a free item (`offer`) or without, added up. */
export function freeItem(data: StorePayouts, offer: boolean, keep: (x: { date: string; store: string }) => boolean): FreeItem {
  const rows = (data.extras?.uberOffers ?? []).filter((x) => x.offer === offer && keep(x));
  return { orders: sum(rows, (x) => x.orders), sales: sum(rows, (x) => x.sales), paid: sum(rows, (x) => x.paid), cost: sum(rows, (x) => x.cost), funded: sum(rows, (x) => x.funded), fee: sum(rows, (x) => x.fee) };
}
/** What the free items were worth on the menu. */
export const menuValue = (x: FreeItem) => x.cost - x.fee + x.funded;

export type Finding = { /** Whose dashboard it goes on. */ about: "payouts" | "offers"; app: string; title: string; why: string; ask: string; amount: string; note: string };

export function findings(data: StorePayouts): Finding[] {
  const out: Finding[] = [];
  const rate = cheaperRate(data);
  if (rate)
    out.push({
      about: "payouts",
      app: "Uber Eats",
      title: `${rate.stores.join(" and ")} ${rate.stores.length === 1 ? "pays" : "pay"} a lower commission than your other stores`,
      why: `On delivery orders it's ${rate.low[0]}%, or ${rate.low[1]}% for Uber One members. Most other stores pay ${rate.typical[0]}% and ${rate.typical[1]}%.`,
      ask: "Ask Uber Eats if the other stores can get the same rate, and what is different about this one",
      amount: usd(rate.extra),
      note: "more paid by the other stores",
    });

  // Stores where most orders have the free item: it goes to people who'd order anyway, not only new customers.
  const stores = [...new Set((data.extras?.uberOffers ?? []).map((x) => x.store))].filter((store) => {
    const [w, wo] = [true, false].map((o) => freeItem(data, o, (x) => x.store === store).orders);
    return w >= 50 && w / (w + wo) >= 0.7;
  });
  if (stores.length) {
    const [w, wo] = [true, false].map((o) => freeItem(data, o, (x) => stores.includes(x.store)));
    if (wo.orders >= 20) {
      const more = w.paid / w.orders - wo.paid / wo.orders;
      out.push({
        about: "offers",
        app: "Uber Eats",
        title: `At ${stores.join(" and ")}, most orders get a free item`,
        why: `Such an order pays ${usd2(w.paid / w.orders)}, and one without ${usd2(wo.paid / wo.orders)}. The free item is worth about ${usd(menuValue(w) / w.orders)} on the menu. That can be fine to win a new customer, but not for someone who would order anyway.`,
        ask: `Try it for new customers only at one store for 3 weeks${stores.length > 1 ? ", and compare with the other" : ""}`,
        amount: `${more > 0 ? "+" : ""}${usd2(more)}`,
        note: "for an order with the free item",
      });
    }
  }

  // The day Uber Eats' part of each free item went down, if it did.
  const byDay = [...Map.groupBy((data.extras?.uberOffers ?? []).filter((x) => x.offer), (x) => x.date)]
    .map(([date, xs]) => ({ date, funded: sum(xs, (x) => x.funded), menu: sum(xs, (x) => x.cost - x.fee + x.funded) }))
    .filter((d) => d.menu > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const part = (d: { funded: number; menu: number }) => d.funded / d.menu;
  const at = byDay.findIndex((d, i) => i >= 7 && byDay.length - i >= 3 && byDay.slice(i).every((x) => part(x) <= part(byDay[i - 1]) - 0.02));
  if (at > 0) {
    const after = byDay.slice(at);
    const [was, is] = [part(byDay[at - 1]), sum(after, (d) => d.funded) / sum(after, (d) => d.menu)];
    const extra = sum(after, (d) => d.menu * was - d.funded);
    const p = (n: number) => `${Math.round(n * 100)}%`;
    out.push({
      about: "offers",
      app: "Uber Eats",
      title: `Uber Eats pays a smaller part of each free item since ${dayRange(byDay[at].date, byDay[at].date)}`,
      why: `It paid ${p(was)} until ${dayRange(byDay[at - 1].date, byDay[at - 1].date)}, and ${p(is)} since.`,
      ask: `Ask for ${p(was)} again when these offers are renewed`,
      amount: usd(extra),
      note: `more cost to you in ${after.length} days`,
    });
  }
  return out;
}

export type Check = { ok: boolean; title: string; text: string; amount: string };
/** Small charges worth a question, then what was checked and matches. */
export function smallChecks(data: StorePayouts): Check[] {
  const out: Check[] = [];
  for (const fees of Map.groupBy(data.extras?.oddFees ?? [], (f) => `${f.app}|${f.name}`).values()) {
    const days = [...Map.groupBy(fees, (f) => f.date)].sort(([a], [b]) => a.localeCompare(b)).map(([d, fs]) => `${dayRange(d, d)} at ${fs.map((f) => f.store).join(", ")}`);
    out.push({ ok: false, title: `${fees[0].app} “${fees[0].name}”`, text: `Charged on ${days.join("; ")}. The report doesn't say what it's for.`, amount: usd(sum(fees, (f) => f.amount)) });
  }
  const pickup = (data.extras?.uberRates ?? []).filter((r) => r.pickup);
  const usual = [...Map.groupBy(pickup, (r) => r.store)].map(([store, rs]) => ({ store, rate: rs.reduce((a, b) => (b.base > a.base ? b : a)).rate, all: rs }));
  const typical = usual.map((r) => r.rate).sort((a, b) => a - b)[Math.floor(usual.length / 2)];
  const dear = usual.filter((r) => r.rate >= typical + 2);
  if (dear.length) out.push({ ok: false, title: "Uber Eats commission on pick-up orders", text: `${dear.map((r) => r.store).join(" and ")} ${dear.length === 1 ? "pays" : "pay"} ${dear[0].rate}%. Most stores pay ${typical}%.`, amount: usd(sum(dear.flatMap((r) => r.all), (r) => (r.base * Math.max(0, r.rate - typical)) / 100)) });
  const { payouts, inPos } = data.checks ?? {};
  if (payouts) out.push({ ok: payouts.matched === payouts.count, title: "DoorDash payouts against its own orders", text: `${payouts.matched} of ${payouts.count} store payouts from ${dayRange(payouts.from, payouts.to)} match.`, amount: usd(payouts.paid) });
  if (inPos) out.push({ ok: inPos.found >= inPos.orders * 0.99, title: `${inPos.store}'s delivery orders are also in Toast`, text: `${inPos.found.toLocaleString("en-US")} of ${inPos.orders.toLocaleString("en-US")} orders were found${inPos.found < inPos.orders ? `, ${inPos.orders - inPos.found} were not` : ""}.`, amount: "" });
  return out;
}

/** Sales against the same weekdays in the 28 days before, as a share up or down. Holidays are left out. Null without enough days. */
export function againstUsual(lines: PayoutLine[], from: string, to: string, first: string): number | null {
  const days = daysOf(from, to).filter((d) => !holiday(d));
  const before = daysOf(plusDays(from, -28), plusDays(from, -1)).filter((d) => d >= first && !holiday(d));
  const weekday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
  const sales = new Map<string, number>();
  for (const l of lines) sales.set(l.date, (sales.get(l.date) ?? 0) + l.sales);
  let [now, usual] = [0, 0];
  for (const d of days) {
    const same = before.filter((b) => weekday(b) === weekday(d));
    if (same.length < 2) return null;
    now += sales.get(d) ?? 0;
    usual += sum(same, (b) => sales.get(b) ?? 0) / same.length;
  }
  return usual > 0 ? now / usual - 1 : null;
}

export type Around = { store: string; before: { sales: number; paid: number }; during: { sales: number; paid: number }; after: { sales: number; paid: number } };
/** DoorDash's buy one, get one weeks against as many weeks before and after, for each store that ran it. Holiday weeks are left out. */
export function aroundOffer(data: StorePayouts): { dates: Record<"before" | "during" | "after", string>; stores: Around[]; rest: Around | null; skipped: boolean } | null {
  const weeks = weeksIn(data.from, data.to);
  const bogo = data.offers.filter((o) => o.kind === "bogo");
  const inWeek = (d: string, w: { from: string; to: string }) => d >= w.from && d <= w.to;
  const orders = weeks.map((w) => addOffers(bogo.filter((o) => inWeek(o.date, w))).orders);
  const most = Math.max(0, ...orders);
  if (most < 20) return null;
  let [a, b] = [orders.indexOf(most), orders.indexOf(most)];
  while (a > 0 && orders[a - 1] >= most / 2) a--;
  while (b < weeks.length - 1 && orders[b + 1] >= most / 2) b++;
  const plain = (w: { from: string; to: string }) => daysOf(w.from, w.to).filter(holiday).length < 3;
  const n = b - a + 1;
  const later = weeks.slice(b + 1);
  const sets = { before: weeks.slice(0, a).filter(plain).slice(-n), during: weeks.slice(a, b + 1), after: later.filter(plain).slice(0, n) };
  if (sets.before.length < n || sets.after.length < n) return null;
  const doordash = data.lines.filter((l) => l.app === "DoorDash");
  const of = (store: string, lines: PayoutLine[]): Around => {
    const add = (ws: typeof weeks) => {
      const t = addUp(lines.filter((l) => ws.some((w) => inWeek(l.date, w))));
      return { sales: t.sales, paid: t.paid };
    };
    return { store, before: add(sets.before), during: add(sets.during), after: add(sets.after) };
  };
  const ran = data.stores.map((s) => s.name).filter((s) => addOffers(bogo.filter((o) => o.store === s && sets.during.some((w) => inWeek(o.date, w)))).orders >= 10);
  const rest = doordash.filter((l) => !ran.includes(l.store));
  const span = (ws: typeof weeks) => dayRange(ws[0].from, ws.at(-1)!.to);
  return {
    dates: { before: span(sets.before), during: span(sets.during), after: span(sets.after) },
    stores: ran.map((s) => of(s, doordash.filter((l) => l.store === s))),
    rest: rest.length ? of(`Other ${data.stores.length - ran.length} stores`, rest) : null,
    skipped: later.slice(0, later.indexOf(sets.after.at(-1)!)).some((w) => !plain(w)),
  };
}
