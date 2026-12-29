// Reading counts out of what someone said or typed on the stock count: numbers in words, units, cases and singles, any order.
// Shared: the server saves what it reads (server/countCall), and the phone shows the numbers while they're still talking.

import { langOf, toEnglish, type Lang } from "./languages";
import { gramsIn, matchName, toCountUnits, type Packs, type StockItem } from "./inventory";

export const UNIT_RE = "cases?|boxe?s?|packs?|gallons?|gal|cartons?|bags?|tins?|liters?|litres?|lbs?|pounds?|kgs?|kilos?|kilograms?|grams?|grammes?|g|millilit(?:er|re)s?|ml|oz|ounces?|quarts?|cups?|pints?|floz|units?|bundles?|bunch(?:es)?|each|pieces?|pcs?";
export const ALIASES: Record<string, string> = { coffee: "espresso", bean: "espresso", avo: "avocado", coriander: "cilantro", chili: "chilli", chile: "chilli", chillie: "chilli", chilie: "chilli" };

/**
 * `loose`: singles on top of the cases ("4 cases plus 7"), or missing from them ("4 cases minus 8", -8). `how`: they said it's more ("two more tofu"), or the right number ("no, two").
 * `place`: where it was counted, because the same item is often kept in more than one place.
 */
export type Said = { item: StockItem; qty: number; unit: string; keep: boolean; loose?: number; how?: "add" | "set"; place?: string; /** Which packs, when they said the sizes. */ packs?: Packs };

/** "5 fried shallot", when it comes in more than one pack size: nobody can tell how much that is. None is none, and a case is on the list. */
export const needsSize = (s: Said) => !!s.item.sizes && !s.keep && s.qty > 0 && (!s.unit || /^(?:units?|packs?|bags?|each|pieces?|pcs?)$/.test(s.unit));

/** What was said as count units: cases and singles added up, "300 g" as 1 unit. Null: a unit that doesn't fit the item. */
export function inCountUnits(s: Said): number | null {
  if (/^(?:case|box)/.test(s.unit) && s.item.pack > 1) return s.qty * s.item.pack + (s.loose ?? 0) < 0 ? null : round(s.qty * s.item.pack + (s.loose ?? 0));
  const n = s.unit ? toCountUnits(s.item, s.qty, s.unit) : s.qty;
  // A few grams is still some: zero means there's none.
  return n == null ? null : n > 0 ? Math.max(0.01, round(n)) : round(n);
}
const round = (n: number) => Math.round(n * 100) / 100;

// ───────── What was said ─────────

const ONES: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const ONE = Object.keys(ONES).join("|");
const TEN = Object.keys(TENS).join("|");
const SMALL = `(?:(?:${TEN})(?:[\\s-]+(?:one|two|three|four|five|six|seven|eight|nine)\\b)?|${ONE})`;
const small = (w: string) => w.split(/[\s-]+/).reduce((n, x) => n + (TENS[x] ?? ONES[x] ?? 0), 0);

const WEIGHT = "lbs?|pounds?|kgs?|kilos?|kilograms?|grams?|g|oz|ounces?";
/** What a transcriber writes for the items' names, and other names for them. */
const SOUNDS: [RegExp, string][] = [
  [/\b(?:toe|to|tow|two|toll) (?:food|foo|fu)\b|\btofoo\b|\btoefu\b/g, "tofu"],
  [/\b(?:tie|ty|tai|thigh) (?=basil|basel|green|chil)/g, "thai "],
  [/\bbasel\b/g, "basil"],
  [/\bchicken (?:tie|thai|tight|thighs?|ty)\b/g, "chicken thigh"],
  [/\bchicken (?:press|rest|breasts?|brest|bread)\b/g, "chicken breast"],
  [/\b(?:shallow|shallows|shalots?|challots?|shallots|chalets?)\b/g, "shallot"],
  [/\b(?:cylantro|salantro|cilandro|celantro)\b/g, "cilantro"],
  [/\bground (?:fork|poor|port)\b|\b(?:minced?|mince) pork\b/g, "ground pork"],
  [/\bbell (?:paper|papers|peppers)\b|\bpeppers\b/g, "bell pepper"],
  [/\bveg(?:gie)? oil\b/g, "vegetable oil"],
  [/\bchill(?:y|ies)\b|\bchilis\b/g, "chilli"],
  // The zones on the count sheet.
  [/\bmain (?:shelf )?(?:to|too)\b/g, "main 2"],
  [/\bmain (?:shelf )?won\b/g, "main 1"],
];
const hundredths = (n: number) => Math.round(n * 100) / 100;
/** "1 2 3 4 5", counted out loud: the last one. */
const lastCounted = (run: string) => {
  const n = run.match(/\d+/g)!.map(Number);
  return n.every((x, i) => x === i + 1) ? String(n.at(-1)) : run;
};
const part = (w: string) => (/3 quarters/.test(w) ? 0.75 : /half/.test(w) ? 0.5 : /quarter/.test(w) ? 0.25 : /2 thirds/.test(w) ? 0.67 : 0.33);

/** "a hundred and fifty" → "150", "twenty-four" → "24", "two and a half" → "2.5", "a dozen" → "12". */
export function digits(text: string, /** "5 packs of 300 g" stays as it is. */ sized = false): string {
  let t = text.toLowerCase().replace(/[’‘]/g, "'");
  for (const [from, to] of SOUNDS) t = t.replace(from, to);
  return t
    // Typed as in a spreadsheet: "=24*3-2", "=13/50". And "10 - 2", but "4-5" is a range.
    .replace(/=[\d\s.*x+/()-]+/g, (f) => f.slice(1).replace(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/g, (all, a: string, b: string) => (Number(b) ? String(hundredths(Number(a) / Number(b))) : all)).replace(/[()]/g, " ").replace(/-/g, " minus "))
    .replace(/(\d) ?\* ?(?=\d)/g, "$1 x ")
    .replace(/(\d+(?:\.\d+)?) [-−] (\d+(?:\.\d+)?)/g, (all, a: string, b: string) => (Number(a) > Number(b) ? `${a} minus ${b}` : all))
    .replace(/(?<![\d.])(\d+(?:\.\d+)?) ?[-–] ?(\d+(?:\.\d+)?)(?![\d.]*[-–]?\d)/g, (all, a: string, b: string) => (Number(b) > Number(a) ? `${a} or ${b}` : all))
    // Typed: "2 1/2", "½", "4+3".
    .replace(/(\d) ?(?:1\/2|½)/g, "$1.5").replace(/1\/2|½/g, "0.5").replace(/(\d) ?(?:1\/4|¼)/g, "$1.25").replace(/1\/4|¼/g, "0.25").replace(/(\d) ?(?:3\/4|¾)/g, "$1.75").replace(/3\/4|¾/g, "0.75")
    .replace(/(\d) (?:1\/3|⅓)/g, "$1.33").replace(/(\d)⅓/g, "$1.33").replace(/\b1\/3\b|⅓/g, "0.33").replace(/(\d) (?:2\/3|⅔)/g, "$1.67").replace(/(\d)⅔/g, "$1.67").replace(/\b2\/3\b|⅔/g, "0.67")
    .replace(/\bfl(?:uid)?\.? ?(?:oz|ounces?)\b/g, "floz").replace(/(\d ?)gms?\b/g, "$1g")
    // "10# pork", as kitchens write pounds. "Kilo gram", as it's sometimes heard.
    .replace(/(\d) ?#/g, "$1 lb").replace(/\bkilo[- ]grams?\b/g, "kilos")
    .replace(/\+/g, " plus ")
    .replace(/\beighty[- ]?sixed\b/g, "86'd")
    .replace(/\banother ones?\b/g, "1 more")
    .replace(/(\d),(?=\d{3}\b)/g, "$1")
    .replace(/\bhalf a dozen\b/g, "6")
    .replace(/\b(?:just )?(?:a|one) (?:second|sec|moment|minute)\b/g, " ")
    // "The last one": not a number.
    .replace(/\b(last|that|this|next|other|right|wrong|which|first|second|third) ones?\b/g, "$1")
    .replace(new RegExp(`\\b(?:(a|\\d+|${SMALL})\\s+)hundred(?:(?:\\s+and)?\\s+(\\d{1,2}|${SMALL})\\b)?`, "g"), (_, h: string, rest?: string) => String((h === "a" ? 1 : /^\d/.test(h) ? Number(h) : small(h)) * 100 + (rest ? (/^\d/.test(rest) ? Number(rest) : small(rest)) : 0)))
    .replace(new RegExp(`\\b${SMALL}\\b`, "g"), (w) => String(small(w)))
    .replace(/\b(a|\d+)\s+thousand\b(?:(?:\s+and)?\s+(\d{1,3})\b)?/g, (_, n: string, rest?: string) => String((n === "a" ? 1 : Number(n)) * 1000 + Number(rest ?? 0)))
    .replace(/\b(a|\d+)\s+dozen\b/g, (_, n: string) => String((n === "a" ? 1 : Number(n)) * 12))
    .replace(/\b1(?:[\s,]+\d+\b(?!\.\d)){2,}/g, lastCounted)
    // "3 full bags", "a full one and a half".
    .replace(/\b(\d+|an?) (?:full|whole|unopened|sealed|closed) (?!of\b|milk\b)/g, "$1 ")
    .replace(/\b(\d+) (?:full|whole|unopened|sealed|closed)(?= and\b)/g, "$1")
    // "A bag and a half", "2 cases and a half case". Not "2 bags and half a bag of cilantro".
    .replace(new RegExp(`\\b(\\d+|an?) (${UNIT_RE}) and (?:an? |1 )?(half|quarter|third|3 quarters|2 thirds)(?: (?:${UNIT_RE}))?(?=\\s*(?:$|[,.;!?]|(?:of|and|in|on|at|left|plus)\\b))`, "g"), (_, n: string, unit: string, some: string) => `${(/^a/.test(n) ? 1 : Number(n)) + part(some)} ${unit}`)
    .replace(/\b(\d+) and (2 thirds|(?:a |1 )?third)\b/g, (_, n: string, some: string) => String(Number(n) + part(some)))
    .replace(/\b2 thirds\b(?: of)?(?: an?\b)?/g, "0.67")
    .replace(/\b(?:a|1) third\b(?: of)?(?: an?\b)?/g, "0.33")
    .replace(/\b(\d+) and (\d) tenths?\b/g, "$1.$2")
    .replace(/\b(\d) tenths?\b(?: of)?(?: an?\b)?/g, "0.$1")
    // Bags are counted in halves and quarters.
    .replace(/\b(?:(\d+) )?point (\d+)(?: (\d))?\b/g, (_, a: string | undefined, b: string, d: string | undefined) => `${a ?? 0}.${b}${d ?? ""}`)
    .replace(/\b(\d+) and (?:a )?half\b/g, "$1.5")
    .replace(/\b(\d+) and 3 quarters\b/g, "$1.75")
    .replace(/\b(\d+) and (?:a |1 )?quarter\b/g, "$1.25")
    .replace(/\b(\d+) and a bit\b/g, "$1")
    .replace(/\b3 quarters\b(?: of)?(?: an?\b)?/g, "0.75")
    .replace(/\b(?:a |1 )?quarter\b(?: of)?(?: an?\b)?/g, "0.25")
    .replace(/\b(?:a |1 )?half\b(?: of)?(?: an?\b)?/g, "0.5")
    .replace(/\banother (?=\d)/g, "more ")
    .replace(/\banother\b/g, "1 more")
    // "3 rows of 4".
    .replace(/(?<![\d.])(\d+(?:\.\d+)?) ?(?:(?:rows?|stacks?|layers?|shelves) (?:of|by)|by|times|x) ?(\d+(?:\.\d+)?)\b/g, (_, a: string, b: string) => String(hundredths(Number(a) * Number(b))))
    // "2 jars of 8 ounces": not always the pack on the list.
    .replace(sized ? /(?!)/g : new RegExp(`\\b(\\d+(?:\\.\\d+)?) (?:jars?|bottles?|tubs?|containers?|packs?|packets?|bags?|blocks?|cans?|units?) of (\\d+(?:\\.\\d+)?) ?(${WEIGHT})\\b`, "g"), (_, n: string, size: string, unit: string) => `${Math.round(Number(n) * Number(size) * 100) / 100} ${unit}`)
    .replace(/\b(\d+(?:\.\d+)?) (?:jars?|bottles?|tubs?|blocks?|containers?|jugs?|packets?|cans?|heads?)\b/g, "$1 units")
    .replace(/\b(\d+(?:\.\d+)?) sacks?\b/g, "$1 bags")
    .replace(new RegExp(`\\b(\\d+(?:\\.\\d+)?) more (${UNIT_RE})\\b`, "g"), "$1 $2 more")
    // "10 less 2", "3 bags minus 1 bag". Cases less singles are joinCases'.
    .replace(/(\d) (?:less|take away) (?=\d)/g, "$1 minus ")
    .replace(new RegExp(`(\\d+(?:\\.\\d+)?) (${UNIT_RE}) (?:minus|less) (\\d+(?:\\.\\d+)?)(?: (${UNIT_RE}))?\\b(?!\\.\\d)`, "g"), (all, a: string, unit: string, b: string, other?: string) => ((other ? other.replace(/s$/, "") === unit.replace(/s$/, "") : !/^(?:case|box)/.test(unit)) && Number(a) >= Number(b) ? `${hundredths(Number(a) - Number(b))} ${unit}` : all))
    // "4 plus 3 plus 2", "72 minus 2".
    .replace(new RegExp(`(?<!\\bcases? of )\\b\\d+(?:\\.\\d+)?(?: +(?:plus|minus) +\\d+(?:\\.\\d+)?)+\\b(?!\\.\\d)(?=\\s*(?:$|[,.;!?]|(?:${UNIT_RE}|in|on|at|and|more|left|here)\\b))(?!\\s*(?:${UNIT_RE}) of\\b)`, "g"), (w) => {
      const n = [...w.matchAll(/(plus|minus)? *(\d+(?:\.\d+)?)/g)].reduce((sum, m) => sum + (m[1] === "minus" ? -1 : 1) * Number(m[2]), 0);
      return n < 0 ? w : String(hundredths(n));
    });
}

// ───────── Where it was counted ─────────

const PLACE = "walk[- ]?in(?: (?:cooler|fridge|freezer|refrigerator))?|freezer|fridge|refrigerator|cooler|reach[- ]?in|dry storage|store ?room|storage(?: room)?|pantry|basement|main (?:shel(?:f|ves) )?[1-9](?!\\.?\\d)|(?:main |top |bottom |middle )?shel(?:f|ves)(?: \\d+)?|prep (?:table|station|area)";
/** Ordinary words too, so only after "on the" or "in the". */
const PLACE_AFTER = "main shelf|line|counter|back|bar|station|kitchen|office|sink";
export const PLACES = new RegExp(`(?:\\b(?:in|on|at|from|inside|by) )?(?:\\b(?:the|my|our) )?\\b(${PLACE})\\b|\\b(?:in|on|at|from|by) the (${PLACE_AFTER})\\b`, "g");
/** One name for a place: the fridge, the refrigerator and the cooler are the same, and so are main shelf 2, shelf 2 and Main 2. */
export const placeKey = (p: string) => (/walk/.test(p) ? "walk-in" : /freezer/.test(p) ? "freezer" : /fridge|refrigerator|cooler|reach/.test(p) ? "fridge" : /^(?:main|shel).*\d$/.test(p) ? `main ${/\d+$/.exec(p)![0]}` : /shel/.test(p) ? p.replace(/^main /, "").replace("shelves", "shelf") : /stor|pantry/.test(p) ? "storage" : p.replace(/^prep.*/, "prep"));
/** The place in a phrase, if there is one. */
export const placeIn = (text: string) => {
  const m = new RegExp(PLACES.source).exec(digits(text));
  return m ? placeKey(m[1] ?? m[2]) : undefined;
};

/** Said to someone else: "order 5 more tofu", "table 12 needs two waters". Numbers in it are not a count. */
const TO_OTHERS = /^(?:(?:hey|hi|yo|ok|okay|so|and|please|can|could|you|someone|somebody|we|i|i'll|i'm|let's|go|going|chef|gotta|should|have|to|also|just)[, ]+)*(?:order|reorder|buy|bring|grab|fetch|get me|hand me|pass me|give me|fire|plate|cook|prep(?! (?:table|station|area))|cut|chop|needs?|sell|sold)\b|\btable \d|\bticket\b|\bto go\b|\bcovers\b/;
const forUs = (t: string) => t.split(/(?<=[.!?;,\n])(?!\d)/).filter((s) => !TO_OTHERS.test(s.trim())).join("");
/** "86 the pork", "we're 86'd on tofu": there's none. */
export const GONE_86 = new RegExp(`(^|[,.;]\\s*|\\band )(?:we(?:'re|'ve| are)? |i |it's )?(?:all )?86(?:'d|ed)?(?: on)? (?:the )?(?=[a-z])(?!(?:${UNIT_RE}|and|plus|more|of)\\b)`, "g");

/** Words around a count that name nothing. What's left after them is an item, or something that isn't on the list. */
export const FILLER = new RegExp(
  `\\b(?:${UNIT_RE}|um+|uh+|er+|ah+|oh|ok(?:ay)?|so|well|like|just|about|around|roughly|maybe|probably|i|i'd|i'm|we|we've|we're|you|it|it's|its|is|are|was|be|there|there's|here|that|that's|this|these|those|the|a|an|of|on|in|at|to|for|with|and|then|also|plus|have|has|had|got|get|see|think|say|said|count|counted|counting|looks|look|left|total|all|altogether|exactly|only|still|more|add|added|adding|extra|additional|full|open|shelf|fridge|freezer|back|yes|yeah|yep|yup|no|nope|not|actually|sorry|wait|make|mean|change|should|keep|put|please|now|next|one|ones|number|right|correct|let|me|let's|my|our|do|did|can|will|last|other|which|first|second|third|wrong)\\b`,
  "g",
);
const N = /\d+(?:\.\d+)?/;

type Amount = { qty: number; unit: string; loose?: number; how?: Said["how"]; place?: string };
/** `unclear`: a number for a name that fits more than one item ("4 milk"). `waiting`: a name at the end with no number yet. */
export type Heard = { said: Said[]; bare: Amount[]; unknown: string[]; unclear: (Amount & { items: StockItem[] })[]; waiting?: StockItem };

// The singles of "4 cases plus 7" travel with the cases as other characters, so they aren't read as a count of their own.
const hide = (n: string) => n.replace(/[\d.]/g, (d) => String.fromCharCode(0xe000 + (d === "." ? 10 : Number(d)))).replace("-", "\ue00b");
const HIDDEN = /[\ue000-\ue00b]+/;
const shown = (s: string) => Number(s.replace(/./g, (d) => (d === "\ue00a" ? "." : d === "\ue00b" ? "-" : String(d.charCodeAt(0) - 0xe000))));
const SINGLES = "(?:\\s+(?:loose|singles?|extra|more|left(?: over)?|units?|bags?))*";
const LESS = /minus|less|short/;
/** Cases and singles as one count: "4 cases plus 7", "4 cases minus 8", "4 cases, 2 short", "4 cases of tofu and 7 loose", "4 cases of 24, plus 7". `alone`: no item was asked about, so "4 cases and 7 tofu" is all tofu. */
function joinCases(t: string, alone: boolean): string {
  let out = t
    // "3 cases and a half".
    .replace(/(\d+) cases? (?:and|plus) (0\.\d+)(?: cases?)?(?! *(?:bags?|units?|bundles?|of)\b)/g, (_, n: string, part: string) => `${Number(n) + Number(part)} cases`)
    // "4 cases, 2 short", "4 cases of tofu but 2 are missing".
    .replace(new RegExp(`(\\d+(?:\\.\\d+)?) (cases?\\b(?: of \\d+)?)((?: of)?(?: (?!and\\b|but\\b)[a-z]+)*?)[\\s,]*(?:and |but )?(\\d+(?:\\.\\d+)?)(?: (?:units?|bags?))?(?: (?:is|are))? (?:short|missing|less)\\b`, "g"), "$1 $2$3 minus $4")
    .replace(new RegExp(`(\\d+(?:\\.\\d+)?) cases? of (\\d+)\\b(?:[\\s,]*(and|plus|minus|less|short)\\s+(\\d+)(?=${SINGLES}\\s*(?:[,.;?!]|$|and\\b|plus\\b)))?`, "g"), (_, n: string, size: string, how?: string, more?: string) => String(Number(n) * Number(size) + (LESS.test(how ?? "") ? -1 : 1) * Number(more ?? 0)))
    .replace(new RegExp(`(\\d+(?:\\.\\d+)?) cases?\\b((?: of)?(?: (?!(?:and|plus|minus|less|short)\\b)[a-z]+)*)[\\s,]*(and|plus|minus|less|short)(?: by)?\\s+(\\d+(?:\\.\\d+)?)${SINGLES}(?=\\s*(?:[,.;?!](?!\\d)|$|and\\b|plus\\b))`, "g"), (_, n: string, name: string, how: string, more: string) => `${n} cases${hide(LESS.test(how) ? `-${more}` : more)}${name}`);
  if (alone) out = out.replace(new RegExp(`(^|[,.;]\\s*)(\\d+(?:\\.\\d+)?) cases? (and|plus|minus|less) (\\d+(?:\\.\\d+)?)${SINGLES}(?: of)?(?= [a-z])(?! (?:cases?|and|plus)\\b)`, "g"), (_, before: string, n: string, how: string, more: string) => `${before}${n} cases${hide(LESS.test(how) ? `-${more}` : more)}`);
  return out;
}

export const wordsOf = (s: string) => s.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2).map((w) => (w.length > 3 ? w.replace(/s$/, "") : w));
/** The items a phrase fits equally well, and whether it also had words that aren't in any of their names ("oaked milk"). */
export function fits(words: string, items: StockItem[]) {
  const said = [...new Set(wordsOf(words).map((w) => ALIASES[w] ?? w))];
  const score = (i: StockItem) => wordsOf(i.name).filter((w) => said.includes(w)).length;
  const best = Math.max(...items.map(score));
  const same = items.filter((i) => score(i) === best);
  return { same, odd: said.some((w) => !same.some((i) => wordsOf(i.name).includes(w))) };
}

const HOLDER = "(?:jars?|bottles?|tubs?|containers?|packs?|packets?|bags?|units?|ones?)";
const AMOUNT = "(\\d+(?:\\.\\d+)?)";
/** A pack size in words, as grams: "300", "300 g", "1 kilo", "the small ones". */
const sizeRe = (sizes: number[]) => `(?:(${sizes.join("|")})(?: ?(?:grams?|g))?|(${sizes.filter((s) => s % 1000 === 0).map((s) => s / 1000).join("|") || "(?!)"}) ?(?:kilos?|kilograms?|kgs?)|(big|bigger|large|larger)|(small|smaller|little))\\b`;
const sizeOfMatch = (sizes: number[], [g, kg, big, small]: (string | undefined)[]) => (g ? Number(g) : kg ? Number(kg) * 1000 : big ? sizes[0] : small ? sizes.at(-1)! : NaN);
/** How many, and the size after a pause or on the other side of the name: "4 packs of fried shallot, 300 grams each", "300 gram packs of fried shallot, 4". Said as one: "4 packs of 300 g". */
function together(t: string, item: StockItem): string {
  const name = `(?:the )?(?:${item.name.toLowerCase().split(" ").slice(0, -1).join(" ")} )?${item.name.toLowerCase().split(" ").at(-1)}s?`;
  const kinds = item.sizes!.flatMap((s) => [`${s} ?(?:grams?|g)`, ...(s % 1000 === 0 ? [`${s / 1000} ?(?:kilos?|kilograms?|kgs?)`] : [])]).join("|");
  const weight = "\\d+(?:\\.\\d+)? ?(?:grams?|g|kilos?|kilograms?|kgs?)";
  const glue = `[\\s,.]+(?:(?:and )?(?:each|every|1|an?|the|they|they're|it|it's|all|those|these)\\b(?: (?:1|one|of them|${HOLDER})\\b)? ?(?:is|are|weighs?)? ?)?(?:of )?`;
  const end = "(?=\\s*(?:$|[,.;!?]|and\\b))";
  const grams = (w: string) => Math.round((toCountUnits(item, parseFloat(w), w.replace(/[\d.\s]+/, "")) ?? 0) * item.per);
  const put = (n: string, w: string) => {
    const g = grams(w);
    // "5 packs, 1500 grams": what they weigh together.
    const each = item.sizes!.includes(g) ? g : (item.sizes!.find((s) => Math.abs(s * Number(n) - g) < 0.01) ?? g);
    return ` ${item.name.toLowerCase()} ${n} packs of ${each} g`;
  };
  return t
    .replace(new RegExp(`\\b${name}[\\s,:]+(?:is |are )?${AMOUNT}(?: ${HOLDER})?${glue}(${weight})(?: ${HOLDER})?(?: each)?${end}`, "g"), (_, n: string, w: string) => put(n, w))
    .replace(new RegExp(`${AMOUNT} (?:${HOLDER} )?(?:of )?${name}${glue}(${weight})(?: ${HOLDER})?(?: each)?${end}`, "g"), (_, n: string, w: string) => put(n, w))
    .replace(new RegExp(`(?<![\\d.] ?|${HOLDER} (?:of )?)\\b(${kinds})(?: ${HOLDER})?(?: of)? ${name}[\\s,:]+${AMOUNT}(?: ${HOLDER})?${end}`, "g"), (_, w: string, n: string) => put(n, w))
    .replace(new RegExp(`\\b${name}[\\s,:]+(${kinds})(?: ${HOLDER})?[\\s,]+${AMOUNT}(?: ${HOLDER})?${end}`, "g"), (_, w: string, n: string) => put(n, w));
}

/**
 * "2 big and 5 small fried shallot", "5 of the 300 grams": put as one weight, "3500 g", for an item that comes in more than one
 * pack size. `packs`: which ones, in the order they come. Null: no such item in it.
 */
function inSizes(text: string, items: StockItem[], current?: StockItem): { t: string; packs: Packs[] } | null {
  if (!items.some((i) => i.sizes)) return null;
  const parts = items.filter((i) => i.sizes).reduce(together, digits(text, true)).split(/([,;\n?!]|\.(?!\d)|\band\b|\bthen\b|\bplus\b)/);
  const named = parts.map((p, i) => (i % 2 ? undefined : itemOf(p.replace(/\b(?:big|bigger|large|larger|small|smaller|little)\b/g, " "), items)));
  if (!current?.sizes && !named.some((i) => i?.sizes)) return null;
  const packs: Packs[] = [];
  /** The part the item's weight so far is in, for "2 big and 5 small". */
  let open: { at: number; packs: Packs } | undefined;
  let owner = current?.sizes ? current : undefined;
  for (let i = 0; i < parts.length; i += 2) {
    if (!parts[i].trim()) continue;
    const next = named.slice(i + 1).find((x) => x);
    const mine = named[i] ?? (owner?.sizes ? owner : next?.sizes && !parts.slice(i, named.indexOf(next)).some((p) => /[;.\n?!]/.test(p) && !/\d/.test(p)) ? next : owner);
    if (named[i] && open && named[i] !== owner && owner) open = undefined;
    owner = mine;
    if (!mine?.sizes) {
      open = undefined;
      continue;
    }
    const here: Packs = {};
    const add = (n: string, size: number) => ((here[size] = (here[size] ?? 0) + Number(n)), " \ue200 ");
    const size = sizeRe(mine.sizes);
    const rest = parts[i]
      .replace(new RegExp(`${AMOUNT} ?(more )?(?:x |${HOLDER} ?)?(?:of (?:them |those )?)?(?:(?:are|is|in) )?(?:the )?${size}(?: ${HOLDER}\\b)?`, "g"), (_, n: string, more: string | undefined, ...m: string[]) => `${more ?? ""}${add(n, sizeOfMatch(mine.sizes!, m))}`)
      // Any other size, said in full: "2 packs of 500 g".
      .replace(new RegExp(`${AMOUNT} ${HOLDER} of (?:the )?${AMOUNT} ?(grams?|g|kilos?|kgs?|lbs?|pounds?|oz|ounces?)\\b`, "g"), (_, n: string, w: string, u: string) => add(n, Math.round(toCountUnits(mine, Number(w), u)! * mine.per)))
      // "The big ones 2", "1000 gram packs 2".
      .replace(new RegExp(`(?<![\\d.] ?)\\b(?:the )?${size}( ${HOLDER})? ${AMOUNT}\\b(?! ?(?:grams?|g|kilos?|kgs?)\\b)`, "g"), (all, ...m: string[]) => ((m[0] || m[1]) && !m[4] ? all : add(m[5], sizeOfMatch(mine.sizes!, m))));
    if (!Object.keys(here).length) {
      if (/\d|\b(?:no|sorry|actually|wait|i mean|make|change)\b/.test(parts[i])) open = undefined;
      continue;
    }
    // "2 big and 5 small" is one count. "2 big, no, 3 big" isn't.
    const words = rest.replace(/\ue200/g, " ");
    if (open && !named[i] && !/\b(?:no|not|sorry|actually|wait|i mean|make|change|more|add|another)\b/.test(words) && !/\d/.test(words)) {
      for (const [k, n] of Object.entries(here)) open.packs[k] = (open.packs[k] ?? 0) + n;
      parts[i] = rest.replace(/\ue200/g, " ");
      parts[i - 1] = " ";
      continue;
    }
    // "2 big and 5 small fried shallot": the name comes with the second one.
    if (open && named[i] && !named[open.at]) {
      for (const [k, n] of Object.entries(here)) open.packs[k] = (open.packs[k] ?? 0) + n;
      parts[i] = rest.replace(/\ue200/g, " ");
      parts[i - 1] = " ";
      continue;
    }
    packs.push(here);
    let first = true;
    parts[i] = rest.replace(/\ue200/g, () => (first ? ((first = false), `\ue201${packs.length - 1}\ue202`) : " "));
    open = { at: i, packs: here };
  }
  if (!packs.length) return null;
  const t = parts.join("").replace(/\ue201(\d+)\ue202/g, (_, i: string) => ` ${gramsIn(packs[Number(i)])} g `).replace(/ +/g, " ").trim();
  return { t, packs };
}

/** The one pack size an answer names: "300", "the small ones", "they're all 1 kilo", "500 grams". Undefined: none, or more than one. */
export function sizeIn(text: string, item: StockItem): number | undefined {
  const t = digits(text).replace(/\b(big|bigger|large|larger|small|smaller|little) 1\b/g, "$1").replace(new RegExp(`\\bnot (?:the |a )?${sizeRe(item.sizes!)}`, "g"), " ");
  const found = [...t.matchAll(new RegExp(`(?<![\\d.])${sizeRe(item.sizes!)}`, "g"))].map((m) => sizeOfMatch(item.sizes!, m.slice(1)));
  if (found.length) return new Set(found).size === 1 ? found[0] : undefined;
  const other = new RegExp(`${AMOUNT} ?(${WEIGHT})\\b`).exec(t);
  const g = other && toCountUnits(item, Number(other[1]), other[2]);
  return g && !/\b(?:total|in all|altogether)\b/.test(t) ? Math.round(g * item.per) : undefined;
}

/** Reads counts said in any order. `current`: the item just asked about, which wins when a name fits two ("milk"). */
export function readSpoken(text: string, items: StockItem[], current?: StockItem): Heard {
  const list = current ? [current, ...items.filter((i) => i !== current)] : items;
  const out: Heard = { said: [], bare: [], unknown: [], unclear: [] };
  const places: string[] = [];
  const placed = (p: string) => (/[\ue100-\ue1ff]/.test(p) ? places[/[\ue100-\ue1ff]/.exec(p)![0].charCodeAt(0) - 0xe100] : undefined);
  const unitOf = (p: string) => new RegExp(`\\d\\s*(${UNIT_RE})\\b`).exec(p)?.[1] ?? "";
  const amountOf = (p: string): Amount => {
    const more = HIDDEN.exec(p)?.[0];
    return { qty: Number(N.exec(p)![0]), unit: unitOf(p), ...(more && { loose: shown(more) }) };
  };
  const itemIn = (p: string) => {
    const words = p.replace(/\d+(?:\.\d+)?/g, " ").replace(FILLER, " ").replace(/[^a-z\s]/g, " ").trim();
    return { words, item: /[a-z]{3,}/.test(words) ? matchName(words, list, (i) => i.name, ALIASES) : undefined };
  };
  const sized = inSizes(text, items, current);
  const t = joinCases(forUs(digits(sized?.t ?? text)), !current)
    .replace(GONE_86, "$1 0 ")
    .replace(PLACES, (_, a?: string, b?: string) => ` ${String.fromCharCode(0xe100 + places.push(placeKey((a ?? b)!)) - 1)} `)
    .replace(/\bplus\b/g, ", more ")
    .replace(new RegExp(`(^|[^\\d.] |[,;]\\s*)an? (${UNIT_RE})\\b`, "g"), "$11 $2")
    // "15, no, 16" and "15 I mean 16": the last one counts. "5 not 6": the first one.
    .replace(new RegExp(`\\d+(?:\\.\\d+)?(?:\\s*(?:${UNIT_RE}))?[\\s,.]*\\b(?:no|sorry|wait|actually|i mean|make that|or rather|scratch that|correction)\\b[\\s,.]*(?:it's|make that|i mean)?\\s*(?=\\d)`, "g"), "")
    .replace(/\bnot \d+(?:\.\d+)?/g, " ")
    // "None", "we're out of matcha", "no matcha".
    .replace(/\b(?:none|nothing|nil)\b(?: of| left)?/g, " 0 ")
    .replace(/\b(?:(?:all |completely )?out of|no more|(?:we |i )?(?:don't|do not) have(?: any| an?)?|there (?:isn't|aren't)(?: any)?)\s+(?=[a-z])/g, " 0 ");
  // "Cilantro, 6 bundles tofu, 12": a pause after each name puts the commas in the wrong place. The name came first and
  // it ends on a number of its own, so each number is for the name before it. Not "6 bundles of tofu": that says whose it is.
  const clauses = t.split(/[,;\n?!]|\.(?!\d)|\band\b|\bthen\b|\bplus\b/).map((x) => x.trim()).filter(Boolean);
  const amountThenName = new RegExp(`^(\\d+(?:\\.\\d+)?(?:\\s*(?:${UNIT_RE})\\b)?)\\s+(?!(?:[a-z]+ )?of\\b)([a-z][^\\d]*)$`);
  const justAmount = new RegExp(`^\\d+(?:\\.\\d+)?(?:\\s*(?:${UNIT_RE}))?$`);
  for (let i = 0; i < clauses.length; i++) {
    if (/\d/.test(clauses[i]) || !itemIn(clauses[i]).item) continue;
    let end = i + 1;
    while (end < clauses.length && itemIn(amountThenName.exec(clauses[end])?.[2] ?? "").item) end++;
    if (end === i + 1 || !justAmount.test(clauses[end] ?? "")) continue;
    const apart = clauses.slice(i + 1, end).flatMap((c) => amountThenName.exec(c)!.slice(1, 3));
    clauses.splice(i + 1, end - i - 1, ...apart);
    i += apart.length;
  }
  // A name on its own waits for the number after it: "Whole milk, 6".
  let waiting: StockItem | undefined;
  // "In the freezer: pork 3, tofu 2".
  let here: string | undefined;
  let cue: Said["how"];
  let prev: Said | undefined;
  for (const clause of clauses) {
    const nums = [...clause.matchAll(new RegExp(N, "g"))];
    const how: Said["how"] = /\b(?:total|in all|altogether)\b/.test(clause) ? "set" : /\b(?:more|add(?:ed|ing)?|extra|additional)\b/.test(clause) ? "add" : /\b(?:no|nope|sorry|actually|wait|changed?|make (?:it|that)|should|instead|mean|meant|wrong|correction|set|put)\b/.test(clause) ? "set" : cue;
    cue = nums.length ? undefined : how;
    if (!nums.length) {
      // "Freezer. Pork 3", or "tofu 3, in the walk-in".
      if (placed(clause) && !itemIn(clause).words) {
        if (prev && !prev.place && !here) prev.place = placed(clause);
        here = placed(clause);
      }
      const no = /^(?:there's |there is |we have |we've got )?no (?=[a-z])/.test(clause);
      const { item } = itemIn(clause);
      if (item && no) out.said.push({ item, qty: 0, unit: "", keep: false });
      waiting = no ? undefined : (item ?? waiting);
      continue;
    }
    // Several in one breath: each piece starts at its number ("6 whole milk 4 oat milk") or ends at it ("whole milk 6 oat milk 4").
    const first = itemIn(clause.slice(0, nums[0].index)).words === "";
    const pieces: string[] = [];
    let from = 0;
    nums.forEach((m, i) => {
      let to = clause.length;
      if (i < nums.length - 1) to = first ? nums[i + 1].index : m.index + m[0].length + (new RegExp(`^(?:\\s*(?:${UNIT_RE})\\b)?(?:\\s*[\\ue100-\\ue1ff])?`).exec(clause.slice(m.index + m[0].length))?.[0].length ?? 0);
      pieces.push(clause.slice(from, to));
      from = to;
    });
    for (const p of pieces) {
      if (/^\s*[\ue100-\ue1ff]/.test(p)) here = placed(p);
      const place = placed(p) ?? here;
      const amount: Amount = { ...amountOf(p), ...(how && { how }), ...(place && { place }) };
      const { item, words } = itemIn(p);
      const got = item ?? (words ? undefined : waiting);
      const fit = item && fits(words, items);
      // "Milk" with two milks on the list: the one just asked about, unless they already answered that or said more.
      if (fit && fit.same.length > 1 && (fit.odd || !current || !fit.same.includes(current) || out.bare.length || out.said.some((s) => s.item === current))) out.unclear.push({ ...amount, items: fit.same });
      else if (got) out.said.push((prev = { item: got, ...amount, keep: false }));
      else if (/[a-z]{3,}/.test(words)) out.unknown.push(words.replace(/\s+/g, " "));
      // "Pork 2 bags and 3 pounds", "tofu 3 on the line plus 2 in the walk-in".
      else if (prev && (amount.how === "add" || (placed(p) && placed(p) !== prev.place) || (amount.unit && prev.unit && amount.unit !== prev.unit && !/^(?:units?|each|pieces?|pcs?)$/.test(amount.unit)))) out.said.push({ item: prev.item, ...amount, how: "add", keep: false });
      else out.bare.push(amount);
      waiting = undefined;
    }
  }
  out.waiting = waiting;
  for (const s of sized ? out.said : []) {
    const p = s.item.sizes && /^g/.test(s.unit) && sized!.packs.find((x) => Math.abs(gramsIn(x) - s.qty) < 0.01);
    if (p) s.packs = p;
  }
  // Said twice in one go: the last one, unless it's more of it or in another place.
  out.said = out.said.filter((s, i) => !out.said.slice(i + 1).some((x) => x.item === s.item && x.how !== "add" && (x.place ?? "") === (s.place ?? "")));
  return out;
}

/** The item a phrase names, if it can only be one. */
export function itemOf(phrase: string, items: StockItem[]): StockItem | undefined {
  const w = digits(phrase).replace(PLACES, " ").replace(/\d+(?:\.\d+)?/g, " ").replace(FILLER, " ").replace(/[^a-z\s]/g, " ").trim();
  if (!/[a-z]{3,}/.test(w) || !matchName(w, items, (i) => i.name, ALIASES)) return undefined;
  const { same } = fits(w, items);
  return same.length === 1 ? same[0] : undefined;
}

/** The numbers in words that haven't reached the server yet, by item. `asking`: the item waiting for its number. */
export function countsIn(text: string, items: StockItem[], asking?: string, lang: Lang = "en"): Record<string, number> {
  const named = items.find((i) => i.key === asking);
  const { counts } = splitQuestions(toEnglish(text, langOf(text, lang)));
  const { said, bare } = readSpoken(counts, items, named);
  const all: Said[] = [...said, ...(named && bare.length === 1 && !said.length ? [{ item: named, ...bare[0], keep: false }] : [])];
  const now: Record<string, number> = {};
  for (const s of all) {
    // KoreFi asks which size first.
    if (needsSize(s)) continue;
    const n = inCountUnits(s);
    if (n != null) now[s.item.key] = round(s.item.key in now && s.how !== "set" ? now[s.item.key] + n : n);
  }
  return now;
}

// ───────── Questions ─────────

const HEY = "(?:(?:hey|hi|ok|okay|so|um+|uh+|and|but|well|wait|sorry|korefi)[, ]+)*";
/** Starts a question wherever it comes. */
const ASKS = "convert|how (?:big|much|many|heavy|large|do|does|should|can|is|are|would)|what(?:'s| is| are| does| do| did| size| unit| about| counts?)|where(?:'s| is| are| do| did| can)|(?:i )?(?:can't|cannot|don't|couldn't) (?:find|see)|(?:can you )?read (?:it|them|that|the list|everything|my count) back";
/** Only at the start: these are ordinary words further on. */
const OPENS = "how|what|which|why|when|who|is|are|am i|does|do (?:i|we|you|they)|did (?:i|you|we)|can (?:i|we|you)|could (?:i|we|you)|should (?:i|we)|have (?:i|we|you)|would|help|hello|are you|tell me (?:how|what|where|which)|i don't (?:know|understand) (?:how|what|where|which)";
/** "Can you make tofu 5", "what about tofu, 5": a count, politely. */
const NOT_ASKED = new RegExp(`^${HEY}(?:(?:can|could|would|will) (?:you|we) (?:please )?(?:put|change|make|set|add|write|mark|remove|correct|update|say|tell|note|leave|let)\\b|(?:what|how) about [^?]*\\d)`);

/** Questions, and the rest. "Tofu 7. How big is a bag of pork?" → counts "Tofu 7.", asked "how big is a bag of pork". */
export function splitQuestions(text: string): { counts: string; asked: string } {
  const counts: string[] = [];
  const asked: string[] = [];
  for (const s of text.replace(/[’‘]/g, "'").split(/(?<=[.?!])\s+/)) {
    const low = s.toLowerCase();
    if (NOT_ASKED.test(digits(low))) counts.push(s);
    // "If I have 300 grams of garlic, how many units is that?" is all one question.
    else if (new RegExp(`^${HEY}(?:(?:${OPENS})\\b|(?:${ASKS})\\b|if )`).test(low) && !(low.startsWith("if ") && !new RegExp(ASKS).test(low))) asked.push(s);
    else {
      const at = low.search(new RegExp(`\\b(?:${ASKS})\\b`));
      if (at < 0) counts.push(s);
      else {
        counts.push(s.slice(0, at));
        asked.push(s.slice(at));
      }
    }
  }
  return { counts: counts.join(" ").trim(), asked: asked.join(" ").trim() };
}

// ───────── Stopping ─────────

const POLITE = "(?:ok(?:ay)?|hey|hi|please|korefi|no|now|just|so|and|alright|all right|well|yes|yeah|can you|could you|will you|would you|you can|you|i want to|i want you to|i'd like to|i need to|i have to|i said|let's|let us|we can|thanks|thank you|go ahead and)";
const CALL = "(?: (?:it|this|that|now|here|korefi|counting|recording|listening|calling|(?:the |this |my )?(?:call|count|agent|phone|conversation|session)))*";
const END = `(?:stop${CALL}|hang up${CALL}|(?:end|quit|cancel|close|exit|leave)(?: (?:the|this|my))? (?:call|count|conversation|session)|disconnect|quit|good ?bye|bye(?:[- ]bye)?|that's enough|enough)`;
const STOPS = new RegExp(`^(?:${POLITE}[\\s,.!]+)*${END}(?:[\\s,.!]+(?:${END}|${POLITE}))*[\\s,.!?]*$`);
const STOPS_AFTER = new RegExp(`(?:[,.;!]\\s*|\\s)(?:(?:and|then|now|ok(?:ay)?|please)[\\s,]+)*(?:stop|hang up|end)(?: (?:the|this))?(?: call| now| please| here)*[\\s,.!]*$`);
const HUSH = new RegExp(`^(?:${POLITE}[\\s,.!]+)*(?:stop (?:talking|speaking|saying (?:that|it))|(?:be |stay |keep )?(?:quiet|silent)|shut up|shush|shh+|hush|silence|don't (?:talk|speak)|no (?:more )?talking)(?:[\\s,.!]+${POLITE})*[\\s,.!?]*$`);

/**
 * "Stop", "end the call", "hang up please": `end`, and `before` is what they said first ("tofu 3 and stop").
 * "Stop talking", "be quiet": `hush`. Null: neither. "Stop" inside a sentence to someone else isn't for KoreFi.
 */
export function stopIn(text: string, lang: Lang = "en"): { is: "end" | "hush"; before: string } | null {
  const t = toEnglish(text, langOf(text, lang)).toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
  if (HUSH.test(t)) return { is: "hush", before: "" };
  if (STOPS.test(t)) return { is: "end", before: "" };
  const at = t.search(STOPS_AFTER);
  // Only after a count, or as a sentence of its own.
  if (at > 0 && (/\d/.test(digits(t.slice(0, at))) || /[,.;!]/.test(t[at])) && !TO_OTHERS.test(t.slice(0, at))) return { is: "end", before: t.slice(0, at).trim() };
  return null;
}

/** The start of what was cut off by a pause: "three hundred" … "grams", "two" … "and a half". */
const CUT = new RegExp(`^(?:and (?:a |1 )?(?:half|quarter|third)|(?:hundred|thousand|point)\\b.*|${UNIT_RE})(?:\\b|$)`);
/** Whether `next` finishes the number that `before` ended on. */
export function carriesOn(before: string, next: string, items: StockItem[]): boolean {
  const b = before.trim().toLowerCase().replace(/[.,;!\s]+$/, "");
  const n = next.trim().toLowerCase().replace(/^[.,;\s]+/, "");
  if (!CUT.test(n) || !/\d$/.test(digits(b)) || /\d/.test(digits(n.replace(/^(?:hundred|thousand|point|and)\b[^,.;]*/, "")))) return false;
  // "Tofu 3." "Bags of basil…" is the next item. "Ten." "Pounds of pork" is one.
  const [was, is] = [itemOf(b, items), itemOf(n, items)];
  return !is || !was || is === was;
}
