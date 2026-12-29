// Questions asked while counting stock: how big a bag is, how many units 300 g is, where something is kept, what's left.
// Most are answered here, at once, from the item list and the count so far. Anything else goes to the AI with the same facts.
// On OpenAI's live voice the model answers by itself from `itemFacts` (server/liveCall). Server only.

import type { Knowledge } from "../knowledge";
import { amountText, convert, fmtNum, fromCountUnits, gramsText, inUnits, isMeasure, matchName, shortAmount, sizeText, toCountUnits, unitName, type StockItem } from "../inventory";
import type { Lang } from "../languages";
import type { ChatModelId } from "../models";
import { ALIASES, digits, FILLER, fits, placeIn, placeKey, PLACES, UNIT_RE } from "../spoken";
import { ask } from "./ai";
import { askClaude } from "./claude";
import type { StockCount } from "./inventory";

const lower = (i: StockItem) => i.name.toLowerCase();
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const names = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
const one = (i: StockItem) => unitName(i, 1) || "one";
const where = (i: StockItem) => (/^main|shelf/i.test(i.place ?? "") ? `on ${i.place!}` : `in the ${i.place!.toLowerCase()}`);
const packSizes = (i: StockItem) => names(i.sizes!.map((s) => `${gramsText(s)} grams`));
const size = (i: StockItem) => (i.sizes ? `${cap(lower(i))} comes in packs of ${packSizes(i)}.` : sizeText(i) ? `One ${one(i)} of ${lower(i)} is ${sizeText(i)}.` : `${cap(lower(i))} is counted in ${unitName(i) || "ones"}.`);
const pack = (i: StockItem) => (i.pack > 1 ? `A case of ${lower(i)} is ${i.pack} ${i.sizes ? `packs of ${gramsText(i.per)} grams` : unitName(i, i.pack) || "pieces"}.` : `${cap(lower(i))} comes one ${one(i)} at a time, not in cases.`);

/** 9.07, 453.6, 9072: as many figures as anyone needs. */
const neat = (n: number) => fmtNum(Math.abs(n) >= 1000 ? Math.round(n) : Math.abs(n) >= 100 ? Math.round(n * 10) / 10 : Math.round(n * 100) / 100);
const LONG: Record<string, [string, string]> = { lb: ["pound", "pounds"], kg: ["kilo", "kilos"], kilogram: ["kilo", "kilos"], g: ["gram", "grams"], gm: ["gram", "grams"], gramme: ["gram", "grams"], oz: ["ounce", "ounces"], floz: ["fluid ounce", "fluid ounces"], ml: ["milliliter", "milliliters"], gal: ["gallon", "gallons"], litre: ["liter", "liters"], bunche: ["bundle", "bundles"], boxe: ["case", "cases"], box: ["case", "cases"] };
/** "2 kilos", "1 case". */
const measured = (n: number, unit: string) => {
  const u = unit.toLowerCase().replace(/s$/, "");
  const [a, b] = LONG[u] ?? [u, `${u}s`];
  return `${neat(n)} ${Number(neat(n)) === 1 ? a : b}`;
};
/** One count unit in every measure staff use. */
const inOthers = (i: StockItem) => {
  const all = (i.kind === "each" ? [] : i.kind === "vol" ? ["floz", "liter", "gallon"] : ["lb", "oz", "kg", "g", ...(/\boil\b/i.test(i.name) ? ["gallon", "liter"] : [])]).flatMap((u) => (fromCountUnits(i, 1, u) == null ? [] : [measured(fromCountUnits(i, 1, u)!, u)]));
  return all.length ? `One ${one(i)} is the same as ${all.join(", or ")}.` : "";
};

/** One item in plain words, for a model to answer from. */
/** What the AI knows about an item. Not its minimum: with it, the voice called items low while they were still being counted. */
export const itemFacts = (i: StockItem) => [`${i.name}: counted in ${i.sizes ? "packs, and shown in grams" : unitName(i) || "ones"}.`, size(i), i.sizes ? "When they don't say which size, the app asks." : inOthers(i), pack(i), i.place && `Kept ${where(i)}.`].filter(Boolean).join(" ");

/** Counted, and under its minimum: "tofu 16 (minimum 20)". */
export const lowNow = (c: StockCount) => c.items.filter((i) => i.low != null && i.key in c.counts && c.counts[i.key] < i.low).map((i) => `${lower(i)} ${shortAmount(i, c.counts[i.key])} (minimum ${shortAmount(i, i.low!)})`);

/** What isn't counted yet: by name when it's a few. More than that are at the top of the list on the screen. */
export const still = (c: StockCount, place?: string) => {
  const left = c.items.filter((i) => !(i.key in c.counts) && !(i.key in c.pending) && !(i.key in (c.na ?? {})) && (!place || keptIn(i, place)));
  return left.length > 4 ? "a few more" : names(left.map(lower));
};
/** A walk-in is a fridge, as far as the item list knows. */
export const keptIn = (i: StockItem, place: string) => {
  const own = placeKey((i.place ?? "").toLowerCase());
  return own === place || (own === "fridge" && place === "walk-in") || (/^(?:shelf|main)/.test(own) && place === "shelf");
};
const SIZE = /\bhow (?:big|much|heavy|large|many)\b|\bsize\b|\bweigh/;
const HOW = "Say each item and how many, in any order. Half and a quarter are fine, and so are cases, like 2 cases plus 3.";

/**
 * "How many kilos is 2 bags of pork?", "500 grams in kg", "how many bags is 25 pounds?". `offer`: it comes to so many of the
 * unit it's counted in, so a yes can put it down.
 */
function conversion(c: StockCount, t: string, it?: StockItem): { say: string; offer?: number } | null {
  const U = `(${UNIT_RE})\\b`;
  const want = new RegExp(`\\bhow many ${U}`).exec(t) ?? new RegExp(`\\b(?:in|into|to|as) (?:an? |1 )?${U}(?!.*\\b(?:in|into|to|as) (?:an? )?(?:${UNIT_RE})\\b)`).exec(t);
  const left = want ? `${t.slice(0, want.index)} ${t.slice(want.index + want[0].length)}` : t;
  const amount = new RegExp(`(\\d+(?:\\.\\d+)?) ?${U}`).exec(left) ?? new RegExp(`\\b(?:an?|the|each|every|per|in|whole|full) ${U}`).exec(left);
  // "How many cases is 30 tofu?"
  const alone = !amount && want && it ? /\d+(?:\.\d+)?/.exec(left)?.[0] : undefined;
  const [from, n] = alone ? [unitName(it!, 1) || "each", Number(alone)] : amount ? (amount.length > 2 ? [amount[2], Number(amount[1])] : [amount[1], 1]) : ["", NaN];
  const to = want?.[1] ?? "";
  if (from && to && isMeasure(from) && isMeasure(to)) {
    const same = convert(n, from, to, !!it && /\boil\b/i.test(it.name));
    if (same != null) return { say: `${measured(n, from)} is ${measured(same, to)}.` };
  }
  if (!it) return null;
  const own = unitName(it, 1) || "one";
  const holds = (u: string) => u.replace(/s$/, "") === own || (own === "unit" && toCountUnits(it, 1, u) === 1 && !isMeasure(u));
  // "How many pounds of pork did I say?"
  const counted = !from && /\b(?:did|have|has|had|got|counted|so far|do)\b/.test(t) ? c.counts[it.key] : undefined;
  const units = counted ?? (from ? (/^(?:case|box)/.test(from) ? (it.pack > 1 ? n * it.pack : null) : toCountUnits(it, n, from)) : null);
  if (units == null || (/^(?:case|box)/.test(from) && n === 1 && (!to || holds(to)))) return null;
  const what = counted != null ? amountText(it, counted) : holds(from) ? inUnits(it, n) : measured(n, from);
  if (to && !holds(to)) {
    const out = fromCountUnits(it, units, to);
    return out == null ? null : { say: `${what} of ${lower(it)} is ${measured(out, to)}.` };
  }
  if (counted != null || holds(from)) return null;
  // "How many units in a case?" is about the case, and not what they have.
  const theirs = n !== 1 || /\b(?:have|got|there's)\b/.test(t);
  return { say: `${what} of ${lower(it)} is ${inUnits(it, Math.round(units * 100) / 100)}.`, ...(theirs && { offer: Math.round(units * 100) / 100 }) };
}

/** Null: not something the list or the count can answer. `about`: the item they were just talking about. */
export function answerFromCount(c: StockCount, asked: string, about?: StockItem): { say: string; item?: StockItem; offer?: { key: string; qty: number } } | null {
  const t = digits(asked).replace(/[?!,]|\.(?!\d)/g, " ").replace(/\s+/g, " ").trim();
  // The item's name, without the words of the question.
  const words = t.replace(PLACES, " ").replace(new RegExp(`\\d+(?:\\.\\d+)?\\s*(?:${UNIT_RE})?\\b`, "g"), " ").replace(FILLER, " ").replace(/\b(?:how|what|what's|where|where's|why|when|who|does|big|much|many|heavy|large|size|weigh|weight|unit|each|inside|come|comes|kept|keep|find|find|can't|cannot|don't|know|if|am|supposed|tell|read|list|item|items|missing|remaining|so|far|korefi|hey|hi|hello|everything|anything|done|else|say|convert|low|minimum|buffer|running|order|reorder|enough|below|under|short|into|as|per|whole|same|equal|equals|worth|would|could|please)\b/g, " ").trim();
  const match = /[a-z]{3,}/.test(words) ? matchName(words, c.items, (i) => i.name, ALIASES) : undefined;
  const fit = match && fits(words, c.items);
  const items = fit ? fit.same : [];
  // "The marinated chicken": something about it that the list doesn't say.
  if (fit && fit.odd) return null;
  // "How big is the bag of beans?": something else, not the last item.
  const other = !match && /[a-z]{3,}/.test(words);
  const it = items[0] ?? (other ? undefined : about);
  const say = (text: string, item = items.length > 1 ? undefined : it) => ({ say: text, item });
  const each = (f: (i: StockItem) => string) => say((items.length ? items : it ? [it] : []).map(f).join(" "));

  if (/\b(?:hear me|you there|listening)\b|^(?:hey |hi )?hello(?: korefi)?$/.test(t)) return say("Yes, I'm listening.", undefined);
  if (/\b(?:outlet|location|branch|which (?:store|restaurant|place)|what (?:store|restaurant)|where (?:am i|are we))\b/.test(t)) return say(`This is the count for ${c.outlet}.`, undefined);

  const got = c.items.filter((i) => i.key in c.counts);
  if (/\bread\b.*\bback\b|\bso far\b|\bwhat (?:have|did) (?:i|we|you)(?: already)? (?:counted?|got|get|said|say|have|written?|write)(?: down)?$/.test(t) && !match) return say(got.length ? `So far: ${got.map((i) => `${lower(i)} ${shortAmount(i, c.counts[i.key])}`).join(", ")}.` : "Nothing yet. Tell me what you have.", undefined);
  const place = placeIn(asked);
  if (!match && !other && place && /\b(?:left|missing|remaining|still need|what's|anything)\b/.test(t)) return say(still(c, place) ? `I still need ${still(c, place)}.` : "Nothing. Everything has a number.", undefined);
  if (!match && !other && /\b(?:left|missing|remaining|still need|anything else|that all|that everything|am i done|are we done|haven't)\b/.test(t)) return say(still(c) ? `I still need ${still(c)}.` : "Nothing. Everything has a number.", undefined);

  if (/\b(?:low|minimum|buffer|below|enough|running (?:out|short)|(?:re)?order)\b/.test(t) && !other) {
    if (match && it?.low != null) return say(`The minimum for ${lower(it)} is ${amountText(it, it.low)}.${it.key in c.counts ? ` You said ${amountText(it, c.counts[it.key])} of ${lower(it)}.` : ""}`);
    if (!match) return say(lowNow(c).length ? `Low: ${lowNow(c).join(", ")}.` : "Nothing is low so far.", undefined);
  }
  if (!match && !other && /\b(?:half|0\.5|open|opened|part|partial|not full|quarter)\b/.test(t)) return say("Say half or a quarter for an open one, like half a bag.");
  const turned = items.length > 1 || other ? null : conversion(c, t, it);
  if (turned) {
    // What they have, in the unit it's counted in: offered, never written down unasked.
    const offer = it && turned.offer != null && turned.offer !== c.counts[it.key] ? { key: it.key, qty: turned.offer } : undefined;
    return { ...say(`${turned.say}${offer ? " Want me to put that down?" : ""}`), offer };
  }
  const amount = new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(${UNIT_RE})\\b`).exec(t);
  if (amount && it && Number(amount[1]) !== 1 && amount[2].replace(/s$/, "") === unitName(it, 1)) {
    const inside = /^([\d.]+) (.+)$/.exec(sizeText(it));
    if (inside) return say(`${inUnits(it, Number(amount[1]))} of ${lower(it)} is ${fmtNum(Number(amount[1]) * Number(inside[1]))} ${inside[2]}.`);
  }
  if (it && /\b(?:did (?:i|we|you)|have (?:i|we|you)|do you have|i (?:say|said)|get the|got the)\b/.test(t) && !/\bfind|see\b/.test(t)) return say(it.key in c.counts ? `You said ${amountText(it, c.counts[it.key])} of ${lower(it)}.` : `Not yet. ${it.sizes ? `How many packs` : unitName(it) ? `How many ${unitName(it)}` : "How many"} of ${lower(it)}?`);
  if (it?.place && /\b(?:where|where's|find|see|kept|shelf|fridge|freezer)\b/.test(t) && !/\bhow\b/.test(t)) {
    const all = items.length ? items : [it];
    const together = all.every((i) => i.place === it.place);
    return say(`${together ? `${cap(names(all.map(lower)))} ${all.length > 1 ? "are" : "is"} ${where(it)}.` : all.map((i) => `${cap(lower(i))} is ${where(i)}.`).join(" ")}${/find|see/.test(t) ? " If there's none, say zero." : ""}`);
  }
  if (it && /\bcases?\b|\bcomes? in\b/.test(t)) return each(pack);
  if (it && (SIZE.test(t) || /\bunits?\b|\bbags?\b|\bbundles?\b|\bcount\b|\bwhat about\b/.test(t))) return each(size);
  if (!it && SIZE.test(t)) return say(other ? `I don't have ${words.replace(/\s+/g, " ")} on today's list.` : "Which item? Say its name and I'll tell you the size.", undefined);
  if (!match && !other && /\b(?:none|zero|0|empty|run out|ran out|don't have)\b/.test(t)) return say("If there's none, say zero.");
  if (!match && !other && /^(?:help|how (?:do|does|should|can)|what (?:do|should) i|tell me (?:how|what)|i don't)/.test(t)) return say(HOW, undefined);
  return null;
}

const RULES = `You are KoreFi, helping someone at a restaurant count the stock. They are walking around with a phone, so answer in one short sentence, in plain words, without markdown.
Use the facts below for sizes, cases, places and what's counted, exactly as written. For other questions about counting or storing food, give brief common-sense help, about exactly what they asked. Use a note from how we do things only if it is about that.
Never invent a rule, price, supplier or number for this restaurant. If the facts don't cover it, reply: "I don't know that one. Ask your shift lead."
If they ask about an item that isn't listed, say it isn't on today's list.
If the message isn't a question for you, reply with only: SKIP`;

/** Anything else they ask. Empty: it wasn't for KoreFi. */
export async function askAboutCount(c: StockCount, asked: string, k: Pick<Knowledge, "howTo">, model: ChatModelId = "free", lang: Lang = "en"): Promise<string> {
  const instructions = `${RULES}${lang === "en" ? "" : `\nAnswer in ${lang === "es" ? "Spanish" : "Thai"}.`}\n\n<items>\n${c.items.map(itemFacts).join("\n")}\n</items>\n<counted>\n${c.items.filter((i) => i.key in c.counts).map((i) => `${i.name}: ${amountText(i, c.counts[i.key])}`).join("\n") || "Nothing yet"}\n</counted>\n<how_we_do_things>\n${k.howTo}\n</how_we_do_things>`;
  const late = new Promise<string>((r) => setTimeout(() => r("I'm not sure. Ask your shift lead."), 6_000));
  const answer = async () => ((model !== "free" && (await askClaude(model, asked, instructions))) || (await ask({ prompt: asked, instructions })).text).replace(/\*\*|__/g, "").trim();
  const text = await Promise.race([answer().catch(() => "I can't answer that right now. Ask your shift lead."), late]);
  return /^SKIP\b/i.test(text) ? "" : text.slice(0, 400);
}
