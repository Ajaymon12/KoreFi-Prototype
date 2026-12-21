// Counting stock by talking to KoreFi: one spoken line in, one short spoken line back, until everything on the list has a
// number. Counts aren't said back: the screen lists them as they're said, and only an odd number is asked about. The saving
// and checking (cases, units, odd numbers) is the same as for messages: server/inventory applyCounts. Server only.
//
// Messages are read by inventory's readCount, which expects "whole milk 6". People talk the other way round ("six whole
// milk, and four oat milk"), say numbers in words and correct themselves, so calls have their own reader here.

import { amountText, fmtNum, matchName, toCountUnits, unitName, type StockItem } from "../inventory";
import { ALIASES, applyCounts, UNIT_RE, type CountCall, type Said, type StockCount } from "./inventory";

// ───────── What was said ─────────

const ONES: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const ONE = Object.keys(ONES).join("|");
const TEN = Object.keys(TENS).join("|");
const SMALL = `(?:(?:${TEN})(?:[\\s-]+(?:one|two|three|four|five|six|seven|eight|nine)\\b)?|${ONE})`;
const small = (w: string) => w.split(/[\s-]+/).reduce((n, x) => n + (TENS[x] ?? ONES[x] ?? 0), 0);

/** "a hundred and fifty" → "150", "twenty-four" → "24", "two and a half" → "2.5", "a dozen" → "12". */
export function digits(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/(\d),(?=\d{3}\b)/g, "$1")
    .replace(/\bhalf a dozen\b/g, "6")
    // "The last one": not a number.
    .replace(/\b(last|that|this|next|other|right|wrong|which|first|second|third) ones?\b/g, "$1")
    .replace(new RegExp(`\\b(?:(a|\\d+|${SMALL})\\s+)hundred(?:(?:\\s+and)?\\s+(\\d{1,2}|${SMALL})\\b)?`, "g"), (_, h: string, rest?: string) => String((h === "a" ? 1 : /^\d/.test(h) ? Number(h) : small(h)) * 100 + (rest ? (/^\d/.test(rest) ? Number(rest) : small(rest)) : 0)))
    .replace(new RegExp(`\\b${SMALL}\\b`, "g"), (w) => String(small(w)))
    .replace(/\b(a|\d+)\s+dozen\b/g, (_, n: string) => String((n === "a" ? 1 : Number(n)) * 12))
    .replace(/\b(\d+) and a half\b/g, "$1.5")
    .replace(/\bhalf an? (?=[a-z])/g, "0.5 ")
    .replace(/\b(\d+) and a (?:quarter|bit)\b/g, "$1");
}

/** Words around a count that name nothing. What's left after them is an item, or something that isn't on the list. */
const FILLER = new RegExp(
  `\\b(?:${UNIT_RE}|um+|uh+|er+|ah+|oh|ok(?:ay)?|so|well|like|just|about|around|roughly|maybe|probably|i|i'd|i'm|we|we've|we're|you|it|it's|its|is|are|was|be|there|there's|here|that|that's|this|these|those|the|a|an|of|on|in|at|to|for|with|and|then|also|plus|have|has|had|got|get|see|think|say|said|count|counted|counting|looks|look|left|total|all|altogether|exactly|only|still|more|full|open|shelf|fridge|freezer|back|yes|yeah|yep|yup|no|nope|not|actually|sorry|wait|make|mean|change|should|keep|put|please|now|next|one|ones|number|right|correct|let|me|let's|my|our|do|did|can|will|last|other|which|first|second|third|wrong)\\b`,
  "g",
);
const N = /\d+(?:\.\d+)?/;

/** `unclear`: a number for a name that fits more than one item ("4 milk"). */
export type Heard = { said: Said[]; bare: { qty: number; unit: string }[]; unknown: string[]; unclear: { qty: number; items: StockItem[] }[] };

const wordsOf = (s: string) => s.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2).map((w) => (w.length > 3 ? w.replace(/s$/, "") : w));
/** The items a phrase fits equally well, and whether it also had words that aren't in any of their names ("oaked milk"). */
function fits(words: string, items: StockItem[]) {
  const said = [...new Set(wordsOf(words).map((w) => ALIASES[w] ?? w))];
  const score = (i: StockItem) => wordsOf(i.name).filter((w) => said.includes(w)).length;
  const best = Math.max(...items.map(score));
  const same = items.filter((i) => score(i) === best);
  return { same, odd: said.some((w) => !same.some((i) => wordsOf(i.name).includes(w))) };
}

/** Reads counts said in any order. `current`: the item just asked about, which wins when a name fits two ("milk"). */
export function readSpoken(text: string, items: StockItem[], current?: StockItem): Heard {
  const list = current ? [current, ...items.filter((i) => i !== current)] : items;
  const out: Heard = { said: [], bare: [], unknown: [], unclear: [] };
  const unitOf = (p: string) => new RegExp(`\\d\\s*(${UNIT_RE})\\b`).exec(p)?.[1] ?? "";
  const itemIn = (p: string) => {
    const words = p.replace(/\d+(?:\.\d+)?/g, " ").replace(FILLER, " ").replace(/[^a-z\s]/g, " ").trim();
    return { words, item: /[a-z]{3,}/.test(words) ? matchName(words, list, (i) => i.name, ALIASES) : undefined };
  };
  const t = digits(text)
    // "15, no, 16" and "15 I mean 16": the last one counts. "5 not 6": the first one.
    .replace(new RegExp(`\\d+(?:\\.\\d+)?(?:\\s*(?:${UNIT_RE}))?[\\s,.]*\\b(?:no|sorry|wait|actually|i mean|make that|or rather)\\b[\\s,.]*(?:it's|make that|i mean)?\\s*(?=\\d)`, "g"), "")
    .replace(/\bnot \d+(?:\.\d+)?/g, " ")
    // "None", "we're out of matcha", "no matcha".
    .replace(/\b(?:none|nothing|nil)\b(?: of| left)?/g, " 0 ")
    .replace(/\b(?:(?:all |completely )?out of|no more)\s+(?=[a-z])/g, " 0 ");
  // A name on its own waits for the number after it: "Whole milk, 6".
  let waiting: StockItem | undefined;
  for (const clause of t.split(/[,;\n?!]|\.(?!\d)|\band\b|\bthen\b|\bplus\b/).map((x) => x.trim()).filter(Boolean)) {
    const nums = [...clause.matchAll(new RegExp(N, "g"))];
    if (!nums.length) {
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
      if (i < nums.length - 1) to = first ? nums[i + 1].index : m.index + m[0].length + (new RegExp(`^\\s*(?:${UNIT_RE})\\b`).exec(clause.slice(m.index + m[0].length))?.[0].length ?? 0);
      pieces.push(clause.slice(from, to));
      from = to;
    });
    for (const p of pieces) {
      const qty = Number(N.exec(p)![0]);
      const { item, words } = itemIn(p);
      const got = item ?? (words ? undefined : waiting);
      const fit = item && fits(words, items);
      // "Milk" with two milks on the list: the one just asked about, unless they already answered that or said more.
      if (fit && fit.same.length > 1 && (fit.odd || !current || !fit.same.includes(current) || out.bare.length || out.said.some((s) => s.item === current))) out.unclear.push({ qty, items: fit.same });
      else if (got) out.said.push({ item: got, qty, unit: unitOf(p), keep: false });
      else if (/[a-z]{3,}/.test(words)) out.unknown.push(words.replace(/\s+/g, " "));
      else out.bare.push({ qty, unit: unitOf(p) });
      waiting = undefined;
    }
  }
  // Said twice in one go: the last one.
  out.said = out.said.filter((s, i) => !out.said.slice(i + 1).some((x) => x.item === s.item));
  return out;
}

const YES = /^(?:oh |um |uh )?(?:yes|yeah|yep|yup|yea|correct|right|that's right|that is right|that's correct|sure|ok|okay|perfect|all good|looks good|sounds good|exactly|it is|it does|looks right|all right|all correct)\b/;
const NO = /^(?:oh |um |uh )?(?:no|nope|nah|wrong|not right|that's wrong|that's not right|incorrect)\b/;
const REPEAT = /\b(?:repeat|say (?:that|it) again|come again|pardon|didn't (?:hear|catch)|what did you say|what was that)\b|^(?:what|sorry|huh)$/;
const SKIP = /\b(?:skip|come back to|later|don't know|not sure|no idea|can't (?:see|find|reach)|next one|pass)\b/;
const FINISH = /\b(?:finish|i'm done|we're done|that's all|that's it|hang up|goodbye|bye|end the call|stop)\b/;

// ───────── The conversation ─────────

const lower = (i: StockItem) => i.name.toLowerCase();
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const firstName = (c: StockCount) => c.person.split(" ")[0];
const missing = (c: StockCount) => c.items.filter((i) => !(i.key in c.counts) && !(i.key in c.pending));
const byKey = (c: StockCount, key?: string) => c.items.find((i) => i.key === key);
const question = (i: StockItem) => (unitName(i) ? `How many ${unitName(i)} of ${lower(i)}?` : `How many ${lower(i)}?`);
/** After the first question, the way a person would go down a list. The unit is said again only when it changes. */
const followUp = (i: StockItem, before: StockItem) => (unitName(i) === unitName(before) ? `And ${lower(i)}?` : unitName(i) ? `And ${lower(i)}, how many ${unitName(i)}?` : `And how many ${lower(i)}?`);
const names = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** Every item has a number, and none is waiting for a yes. */
export const allCounted = (c: StockCount) => !missing(c).length && !Object.keys(c.pending).length;

/** What to ask next: an odd number first, then what's missing, then what was skipped, then one check of the whole list. */
function next(c: StockCount, call: CountCall): string {
  const before = byKey(c, call.asking ?? call.confirm);
  call.asking = call.confirm = undefined;
  if (!allCounted(c)) call.checking = false;
  const odd = c.items.find((i) => i.key in c.pending);
  if (odd) {
    call.confirm = odd.key;
    return `${fmtNum(c.pending[odd.key])} ${unitName(odd) ? `${unitName(odd)} of ` : ""}${lower(odd)}? You usually have up to ${fmtNum(Math.max(odd.shelf ?? 0, odd.keep * 4))}. Is that right?`;
  }
  const left = missing(c);
  const it = left.find((i) => !call.skipped.includes(i.key));
  if (it) {
    call.asking = it.key;
    // Asked again (not heard, or "repeat"): the whole question.
    return before && before !== it ? followUp(it, before) : question(it);
  }
  if (left.length) {
    call.asking = left[0].key;
    return `${left.length > 1 ? `I still need ${names(left.map(lower))}. ` : ""}${question(left[0])} Or say finish.`;
  }
  const asked = call.checking;
  call.checking = true;
  return asked ? "Is everything else right?" : "That's everything. Does it all look right?";
}

/** Ends the call. Everything counted: the count is done and the run carries on. Otherwise it stays open for a message or another call. */
export function endCall(c: StockCount, now: Date) {
  if (!c.call || c.call.endedAt) return;
  c.call.endedAt = c.call.lastAt = now.getTime();
  if (c.state === "asked" && allCounted(c)) c.state = "counted";
}

/** Someone tapped Talk to KoreFi: the first line. After a dropped call it carries on where they were. */
export function startCall(c: StockCount, now: Date): string {
  const again = Object.keys(c.counts).length + Object.keys(c.pending).length > 0;
  c.call = { startedAt: c.call?.startedAt ?? now.getTime(), lastAt: now.getTime(), skipped: [], said: c.call?.said, was: c.call?.was };
  if (c.state === "counted") c.state = "asked";
  const ask = next(c, c.call);
  return again ? `Welcome back, ${firstName(c)}. ${Object.keys(c.counts).length} of ${c.items.length} done. ${ask}` : `Hi ${firstName(c)}. Let's count ${c.outlet}. ${ask}`;
}

/** One thing said on the call → what KoreFi says back. `end`: that was the last line. */
export function countCallTurn(c: StockCount, text: string, now: Date): { say: string; end: boolean } {
  if (!c.call || c.call.endedAt) return { say: startCall(c, now), end: false };
  const call = c.call;
  call.lastAt = now.getTime();
  const t = digits(text).replace(/[.!?,\s]+$/, "").trim();
  if (!t) return { say: next(c, call), end: false };
  c.heard++;
  c.voice++;
  const more = (say: string) => ({ say: `${say} ${next(c, call)}`.trim(), end: false });
  const odd = byKey(c, call.confirm);
  const asked = byKey(c, call.asking) ?? odd;
  const { said, bare: alone, unknown, unclear } = readSpoken(text, c.items, asked);
  // "Three bags" while being asked for cartons: the one item left that's counted in bags.
  const bare = alone.filter((b) => {
    if (!b.unit || /^(?:case|box|pack|each|piece|pc)/.test(b.unit) || (asked && toCountUnits(asked, b.qty, b.unit) != null)) return true;
    const theirs = missing(c).filter((i) => unitName(i, 1) === b.unit.replace(/s$/, "") && !said.some((s) => s.item === i));
    if (theirs.length !== 1) return true;
    said.push({ item: theirs[0], ...b, keep: false });
    return false;
  });

  if (!said.length && !bare.length && !unclear.length && !unknown.length) {
    if (REPEAT.test(t)) {
      call.checking = false;
      return more("");
    }
    if (FINISH.test(t)) return finish(c, now);
    if (odd && YES.test(t)) {
      applyCounts(c, [{ item: odd, qty: c.pending[odd.key], unit: "", keep: true }]);
      return more("OK.");
    }
    if (odd && (NO.test(t) || SKIP.test(t))) {
      delete c.pending[odd.key];
      if (SKIP.test(t)) call.skipped.push(odd.key);
      return more("OK.");
    }
    if (call.checking && YES.test(t)) return finish(c, now);
    if (call.checking && NO.test(t)) return { say: "Which one is wrong? Say the item and the right number.", end: false };
    if (asked && SKIP.test(t)) {
      if (!call.skipped.includes(asked.key)) call.skipped.push(asked.key);
      return more("OK, we'll come back to it.");
    }
  }
  // A number on its own answers what was just asked. Two of them could mean anything, so ask again.
  const all: Said[] = [...said];
  if (bare.length === 1 && asked && !said.some((s) => s.item === asked)) all.unshift({ item: asked, ...bare[0], keep: false });
  else if (bare.length && !all.length) return call.checking ? { say: "Which item is that for?", end: false } : more("I heard more than one number.");

  const lines: string[] = unclear.map((u) => `Is ${fmtNum(u.qty)} for ${u.items.map(lower).join(" or ")}? Say the name with the number.`);
  let [answered, changed, saved] = [false, false, false];
  const before = { ...c.pending, ...c.counts };
  for (const r of applyCounts(c, all)) {
    if (r.is === "saved") {
      noted(call, r.item.key, before[r.item.key], r.qty, text.trim());
      saved = true;
      changed ||= !!r.changed;
      answered ||= r.item === asked;
    } else if (r.is === "unit") lines.push(`I can't turn ${fmtNum(r.said)} ${r.unit} into ${unitName(r.item) || lower(r.item)}.`);
  }
  // Moving on to the next item says it was heard. A word is needed only for a change, or when the same question comes again.
  if (changed) lines.unshift("Changed it.");
  else if (saved && !answered) lines.unshift("Got it.");
  // One question at a time: the unclear number comes before the next item.
  if (unclear.length) return { say: lines.join(" "), end: false };
  if (unknown.length) lines.push(`${cap(unknown[0])} isn't on the list.`);
  if (!lines.length && !all.length) lines.push("Sorry, I didn't catch that.");
  return more(lines.join(" "));
}

/** Remembers what a number came from, and the one it replaced. */
function noted(call: CountCall, key: string, before: number | undefined, qty: number, said: string) {
  (call.said ??= {})[key] = said;
  if (before != null && before !== qty) (call.was ??= {})[key] = before;
}

/** A number set by hand on the screen. `to`: it was for another item, so this one has to be counted again. Null: not a number KoreFi can use. */
export function fixCount(c: StockCount, key: string, qty: number, to = key): { say: string } | null {
  const [from, item] = [byKey(c, key), byKey(c, to)];
  if (!c.call || !from || !item || !Number.isFinite(qty) || qty < 0 || qty > 100_000) return null;
  const n = Math.round(qty * 10) / 10;
  const before = c.pending[to] ?? c.counts[to];
  if (from !== item) {
    delete c.counts[key];
    delete c.pending[key];
    delete c.call.said?.[key];
    delete c.call.was?.[key];
  }
  delete c.pending[to];
  if (before !== n) {
    if (before != null) (c.call.was ??= {})[to] = before;
    c.fixed++;
  }
  c.counts[to] = n;
  // After the call: it's done again, or open for the item that lost its number.
  if (c.call.endedAt) {
    c.state = allCounted(c) ? "counted" : "asked";
    return { say: "" };
  }
  return { say: `Changed it. ${next(c, c.call)}` };
}

function finish(c: StockCount, now: Date) {
  endCall(c, now);
  const left = [...missing(c), ...c.items.filter((i) => i.key in c.pending)];
  return { say: left.length ? `OK, I've saved ${Object.keys(c.counts).length} of ${c.items.length}. Send me ${names(left.map(lower))} when you can. Bye.` : `Thanks, ${firstName(c)}. The count is done, and your manager gets the order next. Bye.`, end: true };
}

// ───────── After the call ─────────

const lasted = (c: StockCount) => {
  const s = Math.max(0, Math.round(((c.call?.endedAt ?? c.call?.lastAt ?? 0) - (c.call?.startedAt ?? 0)) / 1000));
  return s < 60 ? `${s} seconds` : `${Math.round(s / 60)} ${Math.round(s / 60) === 1 ? "minute" : "minutes"}`;
};

/** The summaries as plain text: `staff` lists what was counted, to fix a mistake. `manager` is one line, above the order to approve. */
export function callSummary(c: StockCount): { staff: string; manager: string } {
  const n = Object.keys(c.counts).length;
  const left = c.items.filter((i) => !(i.key in c.counts));
  const checks = [c.odd && `${c.odd} odd ${c.odd === 1 ? "number" : "numbers"} checked`, c.fixed && `${c.fixed} ${c.fixed === 1 ? "correction" : "corrections"}`].filter(Boolean).join(", ");
  return {
    staff: [`${left.length ? "🧺" : "✅"} ${n} of ${c.items.length} counted for ${c.outlet}`, ...c.items.filter((i) => i.key in c.counts).map((i) => `• ${i.name} ${amountText(i, c.counts[i.key])}`), ...(left.length ? [`Not counted: ${names(left.map((i) => i.name))}`] : []), "Wrong one? Just say or type it again."].join("\n"),
    manager: `📞 ${firstName(c)} counted ${left.length ? `${n} of ${c.items.length}` : `all ${n}`} items by call in ${lasted(c)}.${checks ? ` ${checks}.` : ""}`,
  };
}
