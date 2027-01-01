// What a customer's agents (Payout, Chargeback, Promo, Alerts) work out from their stores' payout reports
// (lib/moncafe/storePayouts). Plain code, no AI, so every figure traces back to a report. Money comes in as cents.
import { OFFER_KINDS, PAYOUT_APPS, PAYOUT_LIMIT, addOffers, addUp, dayRange, daysIn, payoutShare, plusDays, underLimit, weeksIn, type OfferKind, type PayoutLine, type StorePayouts } from "./storePayouts";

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

/** DoorDash's money not paid out yet. It pays weekly, so only orders from more than two weeks back look late. */
function stillOwed(data: StorePayouts) {
  const rows = data.extras?.unpaid ?? [];
  const total = rows.reduce((n, x) => n + x.amount, 0);
  if (total < 50) return null;
  const days = rows.map((x) => x.date).sort();
  const late = rows.filter((x) => daysIn(x.date, data.to) > 14).reduce((n, x) => n + x.amount, 0);
  const when = dayRange(days[0], days.at(-1)!);
  return { total, summary: `Not paid yet: DoorDash still owed you ${usd(total)} for ${when} when these reports were made. ${late >= 50 ? `${usd(late)} of it is more than two weeks old, so it looks late.` : "It pays weekly, so this is likely in the next payout."}` };
}

/** A store Uber Eats charges at least 2 points less on delivery orders, and what the others' higher rates cost. */
export function cheaperRate(data: StorePayouts) {
  const all = data.extras?.uberRates ?? [];
  const kinds = [false, true].map((member) => {
    // A store's usual rate is the one most of its sales were charged. Odd one-off rates are left out.
    const usual = [...Map.groupBy(all.filter((r) => !r.pickup && r.member === member), (r) => r.store).values()].map((rs) => rs.reduce((a, b) => (b.base > a.base ? b : a)));
    const sorted = usual.map((r) => r.rate).sort((a, b) => a - b);
    return { member, usual, low: sorted[0], typical: sorted[Math.floor(sorted.length / 2)] };
  });
  if (kinds.some((k) => k.usual.length < 3 || k.typical - k.low < 2)) return null;
  const at = (k: (typeof kinds)[number]) => k.usual.filter((r) => r.rate === k.low).map((r) => r.store);
  const stores = at(kinds[0]).filter((s) => at(kinds[1]).includes(s));
  if (!stores.length) return null;
  const extra = kinds.reduce((n, k) => n + all.filter((r) => !r.pickup && r.member === k.member && !stores.includes(r.store)).reduce((m, r) => m + (r.base * (r.rate - k.low)) / 100, 0), 0);
  const [plain, one] = kinds;
  return { stores, extra, low: [plain.low, one.low], typical: [plain.typical, one.typical], summary: `Worth asking Uber Eats about: ${list(stores)} ${stores.length === 1 ? "pays" : "pay"} ${plain.low}% commission on delivery orders (${one.low}% for Uber One members). Most other stores pay ${plain.typical}% and ${one.typical}%. That difference cost them about ${usd(extra)} from ${dayRange(data.from, data.to)}.` };
}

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
  const [owed, rate] = [stillOwed(data), cheaperRate(data)];
  const dropText = drop ? `Biggest drop: ${drop.store}, down ${points(drop.change!)} to ${pct(drop.share)}.` : "";
  return {
    week: name,
    from: week.from,
    to: week.to,
    payout: pct(share),
    stores: stores.map((s) => ({ store: s.store, payout: pct(s.share), weekBefore: s.prev === null ? "no report" : pct(s.prev), sales: usd(s.sales), paid: usd(s.paid) })),
    apps: PAYOUT_APPS.map((app) => ({ app, s: addUp(now.filter((l) => l.app === app)) })).filter((a) => a.s.sales > 0).map((a) => ({ app: a.app, payout: pct(payoutShare(a.s)) })),
    stillOwed: owed ? usd(owed.total) : "nothing",
    summary: [[`${name}: your stores were paid ${pct(share)} of delivery sales (${usd(all.paid)} of ${usd(all.sales)})${moved}.`, lowText, dropText].filter(Boolean).join(" "), owed?.summary, rate?.summary].filter(Boolean).join("\n\n"),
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

const perHundred = (cost: number, sales: number) => `$${((cost / sales) * 100).toFixed(2)}`;

/** Offers and ads: what they cost, by store, how DoorDash's offers compare, and Uber Eats orders with a free item and without. */
export function weeklyPromos(data: StorePayouts) {
  const { week, name, now, was } = lastWeeks(data);
  const sums = (ls: PayoutLine[]) => {
    const t = addUp(ls);
    return { offers: -t.promos, ads: -t.ads, cost: -t.promos - t.ads, sales: t.sales };
  };
  const [all, before] = [sums(now), sums(was)];
  const stores = [...byStore(now)].map(([store, ls]) => ({ store, ...sums(ls) })).filter((s) => s.sales > 0).sort((a, b) => b.cost / b.sales - a.cost / a.sales);
  const moved = !was.length ? "" : usd(all.cost) === usd(before.cost) ? ", the same as the week before" : `, ${usd(all.cost - before.cost)} ${all.cost > before.cost ? "more" : "less"} than the week before`;

  // One week is too few orders per kind of offer, so these cover the last four.
  const from = plusDays(week.to, -27) < data.from ? data.from : plusDays(week.to, -27);
  const four = dayRange(from, week.to);
  const recent = <T extends { date: string }>(xs: T[]) => xs.filter((x) => x.date >= from && x.date <= week.to);
  const kinds = [...Map.groupBy(recent(data.offers).filter((o) => o.kind !== "ads"), (o) => o.kind)]
    .map(([kind, ls]) => ({ name: OFFER_KINDS[kind as OfferKind], ...addOffers(ls) }))
    .filter((k) => k.orders >= 20 && k.sales > 0)
    .sort((a, b) => a.cost / a.sales - b.cost / b.sales);
  const [best, worst] = [kinds[0], kinds.at(-1)];
  const newest = kinds.filter((k) => k.newCustomers > 0).sort((a, b) => b.newCustomers - a.newCustomers).slice(0, 2);
  const doordash = kinds.length > 1 ? `DoorDash offers, ${four}: ${best.name} cost the least (${perHundred(best.cost, best.sales)} per $100 of sales) and ${worst!.name} the most (${perHundred(worst!.cost, worst!.sales)}).${newest.length ? ` Most new customers: ${newest.map((k) => `${k.name} (${k.newCustomers})`).join(", ")}.` : ""}` : "";

  const uber = (offer: boolean) => recent(data.extras?.uberOffers ?? []).filter((x) => x.offer === offer).reduce((t, x) => ({ orders: t.orders + x.orders, sales: t.sales + x.sales, paid: t.paid + x.paid }), { orders: 0, sales: 0, paid: 0 });
  const [w, wo] = [uber(true), uber(false)];
  const each = (n: number, orders: number) => `$${(n / orders / 100).toFixed(2)}`;
  const uberText = w.orders >= 20 && wo.orders >= 20 ? `Uber Eats, ${four}: an order with a buy one, get one free item paid you ${each(w.paid, w.orders)} on ${each(w.sales, w.orders)} of food, and one without paid ${each(wo.paid, wo.orders)} on ${each(wo.sales, wo.orders)}. This doesn't show how many orders the offer brought in.` : "";
  const top = stores.filter((s) => s.cost >= 50).slice(0, 3);
  return {
    week: name,
    from: week.from,
    to: week.to,
    cost: usd(all.cost),
    stores: stores.map((s) => ({ store: s.store, offers: usd(s.offers), ads: usd(s.ads), perHundred: perHundred(s.cost, s.sales) })),
    doordashOffers: kinds.map((k) => ({ offer: k.name, orders: k.orders, sales: usd(k.sales), cost: usd(k.cost), perHundred: perHundred(k.cost, k.sales), newCustomers: k.newCustomers })),
    summary: [
      [
        all.sales > 0 ? `${name}: offers and ads cost you ${usd(all.cost)} (${perHundred(all.cost, all.sales)} of every $100 in sales)${moved}. Offers were ${usd(all.offers)} and ads ${usd(all.ads)}.` : `${name}: there were no delivery sales.`,
        top.length ? `Highest for their sales: ${top.map((s) => `${s.store} (${perHundred(s.cost, s.sales)} per $100)`).join(", ")}.` : "",
      ].filter(Boolean).join(" "),
      doordash,
      uberText,
    ].filter(Boolean).join("\n\n"),
  };
}

/** Days that are never normal, so they're neither checked nor used to say what's usual: Thanksgiving week, Dec 24–26, New Year's Day and July 4. */
export function holiday(iso: string) {
  if (["12-24", "12-25", "12-26", "01-01", "07-04"].includes(iso.slice(5))) return true;
  const first = new Date(`${iso.slice(0, 4)}-11-01T00:00:00Z`).getUTCDay();
  const monday = `${iso.slice(0, 4)}-11-${String(1 + ((11 - first) % 7) + 21 - 3).padStart(2, "0")}`;
  return iso >= monday && iso <= plusDays(monday, 6);
}
export type Alert = { date: string; store: string; kind: "Low sales" | "High ad spend" | "Low payout"; text: string; /** What to look at. */ check: string; now: number; usual: number };

const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);

/** Store days far from that store's usual, between two dates, newest first. Usual sales: the last four of the same weekday. Usual ads and payout: the last 28 days. */
export function alertsBetween(data: StorePayouts, from: string, to: string): Alert[] {
  const days = Map.groupBy(data.lines, (l) => `${l.store}|${l.date}`);
  const on = (store: string, date: string, app?: string) => addUp((days.get(`${store}|${date}`) ?? []).filter((l) => !app || l.app === app));
  // The apps' ad fees and DoorDash's fees for running offers: both go up when a campaign is set too high.
  const fees = new Map<string, number>();
  for (const o of data.offers) if (o.kind !== "ads") fees.set(`${o.store}|${o.date}`, (fees.get(`${o.store}|${o.date}`) ?? 0) + o.fees);
  const adsOn = (store: string, date: string) => (fees.get(`${store}|${date}`) ?? 0) - on(store, date).ads;
  const back = (date: string, step: number, times: number) => Array.from({ length: times }, (_, i) => plusDays(date, -step * (i + 1))).filter((d) => d >= data.from && !holiday(d));
  const stores = [...byStore(data.lines).keys()];
  const out: Alert[] = [];
  for (let d = to; d >= from && d >= data.from; d = plusDays(d, -1)) {
    // Without a month behind it, a day has no usual to compare with.
    if (holiday(d) || plusDays(d, -MONTH) < data.from) continue;
    const [weekdays, month] = [back(d, 7, 10).slice(0, 4), back(d, 1, 28)];
    // A charge outside the usual ones is one alert for all its stores, so it isn't said again as high ads or a low payout.
    const charged = new Set<string>();
    for (const all of Map.groupBy((data.extras?.oddFees ?? []).filter((f) => f.date === d), (f) => `${f.app}|${f.name}`).values()) {
      const total = all.reduce((n, f) => n + f.amount, 0);
      if (total < 4000) continue;
      all.sort((a, b) => b.amount - a.amount).forEach((f) => charged.add(f.store));
      out.push({ date: d, store: all.length === 1 ? all[0].store : `${all.length} stores`, kind: "High ad spend", now: total, usual: 0, text: `${all[0].app} charged a separate “${all[0].name}” of ${usd(total)}${all.length > 1 ? ` in all (${all.map((f) => `${f.store} ${usd(f.amount)}`).join(", ")})` : ""}`, check: `Ask ${all[0].app} what this fee is for` });
    }
    for (const store of stores) {
      const found = out.length;
      const add = (kind: Alert["kind"], now: number, usual: number, text: string, check: string) => out.push({ date: d, store, kind, now, usual, text, check });
      const apps = PAYOUT_APPS.map((app) => ({ app, v: on(store, d, app).sales, u: mean(weekdays.map((x) => on(store, x, app).sales)) }));
      const stopped = apps.filter((a) => a.v < 0.3 * a.u && a.u - a.v >= 20000);
      const today = on(store, d);
      const usual = mean(weekdays.map((x) => on(store, x).sales));
      const open = (app: string) => `Check that the store was open on ${app} all day`;
      if (today.sales < 0.5 * usual && usual - today.sales >= 20000) {
        const down = apps.filter((a) => a.u - a.v >= 5000).map((a) => `${a.app} ${usd(a.v)}, usually ${usd(a.u)}`);
        add("Low sales", today.sales, usual, `sales were ${usd(today.sales)}, usually about ${usd(usual)}${down.length ? ` (${down.join("; ")})` : ""}`, stopped.length === 1 ? open(stopped[0].app) : "Check the store's hours that day");
      } else for (const a of stopped) add("Low sales", a.v, a.u, `${a.app} sales were ${usd(a.v)}, usually about ${usd(a.u)}`, open(a.app));
      const [ads, usualAds] = [adsOn(store, d), mean(month.map((x) => adsOn(store, x)))];
      if (charged.has(store)) continue;
      if (ads >= 1.75 * usualAds && ads - usualAds >= 4000) add("High ad spend", ads, usualAds, `ads and offer fees cost ${usd(ads)}, usually about ${usd(usualAds)}`, "Check the ad budget for that day");
      const [p, u] = [payoutShare(today), payoutShare(addUp(month.map((x) => on(store, x))))];
      if (out.length === found && today.sales >= 20000 && p !== null && u !== null && u - p >= 0.12) add("Low payout", p, u, `payout was ${pct(p)}, usually about ${pct(u)}`, today.sales < 0.7 * usual ? "Check why orders were low" : "Check ads and fees for that day");
    }
  }
  return out;
}
/** Days of reports needed before a day can be judged. */
export const MONTH = 31;

/** Ads up at three or more stores on a day read as one alert. */
export function alertLines(alerts: Alert[]): { date: string; kind: Alert["kind"]; title: string; text: string; check: string }[] {
  return [...Map.groupBy(alerts, (a) => a.date)].flatMap(([date, all]) => {
    const ads = all.filter((a) => a.kind === "High ad spend" && a.usual > 0);
    const many = ads.length >= 3;
    const each = all.filter((a) => !many || !ads.includes(a)).map((a) => ({ date, kind: a.kind, title: a.store, text: a.text, check: a.check }));
    if (!many) return each;
    return [...each, { date, kind: "High ad spend" as const, title: `${ads.length} stores`, text: `ads and offer fees cost far more than usual: ${ads.map((a) => `${a.store} ${usd(a.now)}, usually ${usd(a.usual)}`).join("; ")}`, check: "Check the ad budgets for that day" }];
  });
}

/** Alerts for the newest seven days the reports cover, newest first. Ads up at three or more stores on a day are one line. */
export function dailyAlerts(data: StorePayouts) {
  if (daysIn(data.from, data.to) < MONTH + 7) throw new Error("Alerts need about five weeks of payout reports, to know what's usual.");
  const from = plusDays(data.to, -6);
  const alerts = alertsBetween(data, from, data.to);
  const skipped = Array.from({ length: 7 }, (_, i) => plusDays(from, i)).filter(holiday);
  const lines = alertLines(alerts).map((a) => `${dayRange(a.date, a.date)}, ${a.title}: ${a.text}.`);
  const span = dayRange(from, data.to);
  const left = skipped.length ? ` ${dayRange(skipped[0], skipped.at(-1)!)} ${skipped.length === 1 ? "is a holiday, so it wasn't" : "are holidays, so they weren't"} checked.` : "";
  return {
    from,
    to: data.to,
    count: lines.length,
    alerts,
    summary: [`${lines.length ? `${lines.length} ${lines.length === 1 ? "thing" : "things"} to look at` : "Nothing unusual"} for ${span}, the newest days in your reports.${left}`, lines.join("\n")].filter(Boolean).join("\n\n"),
  };
}
