// What it costs to send someone from their own store to cover at another one: a ride there and back, which the
// restaurant pays (owners do this today, e.g. Vikram pays the ride when he moves staff between stores).
// Distances are straight lines between the outlets' rough locations, times 1.3 for the roads; the fare is a typical
// Chicago rideshare: $3 plus $1.90 a mile, each way. An estimate for choosing between options, not a quote.

/** Rough location of each Mon' Cafe outlet (the intersection it's named after). */
const PLACES: Record<string, [number, number]> = {
  "Carol Stream": [41.9125, -88.1348],
  "71st & Western": [41.765, -87.6835],
  "79th & Cicero": [41.75, -87.741],
  "87th & Stoney": [41.7365, -87.586],
  "Chicago & Halsted": [41.8966, -87.647],
  "Damen & Chicago": [41.896, -87.677],
  "Hyde Park": [41.7943, -87.5907],
  "Montrose & N Elston": [41.9612, -87.724],
  Gurnee: [42.3703, -87.902],
  "Oak Park": [41.885, -87.7845],
};

/** Further than this by road and nobody is asked to come over: it's not a ride anyone takes for one shift. */
export const MAX_RIDE_MILES = 15;

const miles = (a: [number, number], b: [number, number]) => {
  const r = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(r(b[0] - a[0]) / 2) ** 2 + Math.cos(r(a[0])) * Math.cos(r(b[0])) * Math.sin(r(b[1] - a[1]) / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(h));
};

export type Ride = { miles: number; cost: number };

/** The ride from `from` to `to` and back. Same outlet: none (0). Unknown outlet: null, so they aren't asked to travel. */
export function rideBetween(from: string, to: string): Ride | null {
  if (from === to) return { miles: 0, cost: 0 };
  const a = PLACES[from];
  const b = PLACES[to];
  if (!a || !b) return null;
  const road = miles(a, b) * 1.3;
  return { miles: Math.round(road * 10) / 10, cost: 2 * Math.round(3 + 1.9 * road) };
}
