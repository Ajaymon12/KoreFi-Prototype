// The demo restaurant's stock items, one a line, as My restaurant → Stock items keeps them (read by inventory's stockItemsOf).
// Shared by the server's starter knowledge and the staff phone app.

import { stockItemsOf } from "./inventory";

const CAFE = [
  "Whole milk: gallon, case of 4, keep 10, shelf 32, Milk and dairy, $18 a case",
  "Oat milk: carton (32 oz), case of 6, keep 6, shelf 24, Milk and dairy, $21 a case",
  "Espresso beans: bag (5 lb), keep 2, shelf 8, Coffee beans, $62 a bag",
  "Matcha: tin (1 lb), keep 1, shelf 4, Coffee beans, $38 a tin",
  "Butter croissants: each, case of 24, keep 12, shelf 72, Bakery, $26 a case",
  "Almond croissants: each, case of 12, keep 6, shelf 36, Bakery, $19 a case",
  "Avocados: each, case of 48, keep 12, shelf 60, Produce, $58 a case",
];
// In the order of the kitchen's own count sheet, zone by zone: Main 1, Main 2, freezer, fridge. "Low under" is one outlet's
// minimum (each outlet has its own), and "check over" is a little above the most the kitchen has written down. Neither is
// "keep" or "shelf", so the desktop's Inventory agent still doesn't reorder these; the phone app's order does (managerPractice, suggest).
// "Uses a day" is a rough average from the Tennessee outlet's daily counts, one day to the next, leaving out days it went up.
// Fried garlic had only 9 such days. Other outlets start with the same numbers.
// "Also in" is another pack size it has come in: the count asks which one when they don't say, and shows grams.
// Not confirmed: elsewhere fried shallot is written as 227 g and fried garlic as 8 oz.
const SJ_DISTRIBUTOR = [
  // 560 oz is 35 lb, the usual jug of frying oil: a weight, not fluid ounces.
  "Vegetable oil: unit (560 oz / 35 lb), single, SJ Distributor, low under 2, uses 0.8 a day, check over 6, on Main 1",
  "Fried shallot: unit (1000 g), also in 300 g, case of 12, SJ Distributor, low under 2, uses 1.8 a day, check over 40, on Main 2",
  "Fried garlic: unit (300 g), case of 12, SJ Distributor, low under 3, uses 3.1 a day, check over 30, on Main 2",
  "Ground pork: bag (10 lb), single, SJ Distributor, low under 2, uses 0.3 a day, check over 14, in Freezer",
  "Tofu: unit (1 lb), case of 12, SJ Distributor, low under 20, uses 10.6 a day, check over 45, in Refrigerator",
  "Cilantro: bundle (70 g), single, SJ Distributor, low under 2, uses 0.8 a day, check over 12, in Refrigerator",
  "Thai basil: bag (1 lb), single, SJ Distributor, low under 0.5, uses 0.4 a day, check over 4, in Refrigerator",
  "Bell pepper: bag (5 lb), single, SJ Distributor, low under 0.5, uses 0.4 a day, check over 4, in Refrigerator",
  "Thai green chilli: bag (1 lb), single, SJ Distributor, low under 0.5, uses 0.3 a day, check over 6, in Refrigerator",
  "Raw chicken breast: bag (10 lb), case of 4, SJ Distributor, low under 4, uses 1.3 a day, check over 15, in Refrigerator",
  "Raw chicken thigh: bag (10 lb), case of 4, SJ Distributor, low under 8, uses 8.8 a day, check over 55, in Refrigerator",
];
/** Everything My restaurant knows. The cafe items stay because the order forecast works from them. */
export const STOCK_NOTE = [...CAFE, ...SJ_DISTRIBUTOR].join("\n");
/** What staff count on the phone: only the kitchen's daily sheet. */
export const COUNT_ITEMS = stockItemsOf({ stockItems: SJ_DISTRIBUTOR.join("\n") });
export const STOCK_NAMES = COUNT_ITEMS.map((i) => i.name);
