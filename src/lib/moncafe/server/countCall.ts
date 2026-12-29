// Counting stock by talking to KoreFi: one spoken line in, one short spoken line back, until everything on the list has a
// number. On a call they say the list in any order while KoreFi listens (`listing`), and what's left is named together, never asked one by one. Counts aren't said back: the screen lists them as they're said, and only an odd number is asked about. The saving
// and checking (cases, units, odd numbers) is the same as for messages: server/inventory applyCounts. Server only.
//
// What was said is read by ../spoken, which the phone uses too. Questions about the count are answered by ./countQuestions.

import { amountText, fmtNum, gramsIn, shortAmount, toCountUnits, unitName, type Packs, type StockItem } from "../inventory";
import { langOf, toEnglish } from "../languages";
import { carriesOn, digits, GONE_86, inCountUnits, fits, itemOf, needsSize, placeIn, placeKey, PLACES, readSpoken, sizeIn, splitQuestions, stopIn } from "../spoken";
import { answerFromCount, keptIn, lowNow, still } from "./countQuestions";
import { applyCounts, type CountCall, type Said, type StockCount } from "./inventory";

const YES = /^(?:oh |um |uh )?(?:yes|yeah|yep|yup|yea|correct|right|that's right|that is right|that's correct|sure|ok|okay|perfect|all good|looks good|sounds good|exactly|it is|it does|looks right|all right|all correct)\b/;
const NO = /^(?:oh |um |uh )?(?:no|nope|nah|wrong|not right|that's wrong|that's not right|incorrect)\b/;
const REPEAT = /\b(?:repeat|say (?:that|it) again|come again|pardon|didn't (?:hear|catch)|what did you say|what was that)\b|^(?:what|sorry|huh)$/;
const SKIP = /\b(?:skip|come back to|later|don't know|not sure|no idea|can't (?:see|find|reach)|next one|pass)\b/;
const FINISH = /\b(?:finish|i'm done|we're done|that(?:'s| is|s) (?:all|it|everything)|nothing else)\b/;

// ───────── The conversation ─────────


const lower = (i: StockItem) => i.name.toLowerCase();
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const firstName = (c: StockCount) => c.person.split(" ")[0];
const missing = (c: StockCount) => c.items.filter((i) => !(i.key in c.counts) && !(i.key in c.pending) && !(i.key in (c.na ?? {})));
const byKey = (c: StockCount, key?: string) => c.items.find((i) => i.key === key);
const question = (i: StockItem) => (i.sizes ? `How many packs of ${lower(i)}, and which size?` : unitName(i) ? `How many ${unitName(i)} of ${lower(i)}?` : `How many ${lower(i)}?`);
/** After the first question, the way a person would go down a list. The unit is said again only when it changes. */
const followUp = (i: StockItem, before: StockItem) => (unitName(i) === unitName(before) ? `And ${lower(i)}?` : unitName(i) ? `And ${lower(i)}, how many ${unitName(i)}?` : `And how many ${lower(i)}?`);
const names = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** A few by name; more than that are on the screen. */
const few = (xs: StockItem[], many: string) => (xs.length > 4 ? many : names(xs.map(lower)));

/** Items with no usual amount in My restaurant still get a check on a call, for a misheard "fifty": ten cases, or 25 of what comes singly. */
const most = (i: StockItem) => (i.pack > 1 ? i.pack * 10 : 25);
/** Far more than the last count is checked too: it's how a case gets counted as a bag. Not where the kitchen's own highest is known: a delivery is often three times what was left. */
const tooMany = (c: StockCount) => (i: StockItem) => i.high ?? Math.min(most(i), i.key in (c.prev ?? {}) ? Math.max(c.prev![i.key] * 3, c.prev![i.key] + 5) : Infinity);
const oddLine = (c: StockCount, i: StockItem) => {
  const usual = Math.max(i.shelf ?? 0, i.keep * 4);
  const last = c.prev?.[i.key];
  return `${i.sizes ? `${amountText(i, c.pending[i.key])} of ` : `${fmtNum(c.pending[i.key])} ${unitName(i) ? `${unitName(i)} of ` : ""}`}${lower(i)}?${usual ? ` You usually have up to ${fmtNum(usual)}.` : last != null && (i.high || c.pending[i.key] <= most(i)) ? ` Last time it was ${shortAmount(i, last)}.` : ""} Is that right?`;
};

/** An item was named on a call and its number hasn't come: the question for it. */
export function numberFor(c: StockCount): string {
  const { call } = c;
  if (!call?.listing || call.endedAt || call.size || call.again || call.confirm || call.empty || call.loose) return "";
  const item = c.items.find((i) => i.key === call.asking);
  return item && !(item.key in c.counts) && !(item.key in c.pending) && !c.na?.[item.key] ? question(item) : "";
}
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
    return oddLine(c, odd);
  }
  const left = missing(c);
  // They say the list in any order, on a call or in the app's chat.
  if (left.length && call.live) return listRest(c, call);
  const it = left.find((i) => !call.skipped.includes(i.key));
  if (it) {
    call.asking = it.key;
    // Asked again (not heard, or "repeat"): the whole question.
    return before && before !== it ? followUp(it, before) : question(it);
  }
  if (left.length) {
    call.asking = left[0].key;
    return `${left.length > 1 ? `I still need ${few(left, "a few more")}. ` : ""}${question(left[0])} Or say finish.`;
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

/** Someone tapped Talk to KoreFi: the first line. After a dropped call it carries on where they were. `listing`: they say the list themselves. */
export function startCall(c: StockCount, now: Date, listing = false): string {
  const again = Object.keys(c.counts).length + Object.keys(c.pending).length > 0 || !!c.call?.size;
  c.call = { startedAt: c.call?.startedAt ?? now.getTime(), lastAt: now.getTime(), skipped: [], said: c.call?.said, was: c.call?.was, places: c.call?.places, undo: c.call?.undo, packs: c.call?.packs, size: c.call?.size, lang: c.call?.lang };
  if (c.state === "counted") c.state = "asked";
  c.na ??= {};
  c.notes ??= [];
  c.call.live = listing;
  c.call.listing = listing && missing(c).length > 0;
  const unsized = byKey(c, c.call.size?.key);
  const ask = unsized ? sizeLine(unsized, c.call.size!.qty) : c.call.listing ? (again ? REST : "Tell me what you have, in any order.") : next(c, c.call);
  // Where they are and how far they've got is on the screen, and said only if they ask.
  return `${again ? "Welcome back" : "Hi"}${again ? ", " : " "}${firstName(c)}. ${ask}`;
}

/** A second number for something already counted, when they didn't say which they meant. */
const againLine = (c: StockCount, i: StockItem, qty: number) => `${cap(lower(i))} is ${amountText(i, c.counts[i.key] ?? 0)} already. Add ${shortAmount(i, qty)}, or change it to ${shortAmount(i, qty)}?`;
const inAll = (c: StockCount, i: StockItem) => `${cap(lower(i))}, ${amountText(i, c.counts[i.key] ?? c.pending[i.key] ?? 0)} in all.`;
const round = (n: number) => Math.round(n * 100) / 100;
const homeOf = (i: StockItem) => placeKey((i.place ?? "").toLowerCase());

/**
 * The same item is often kept in more than one place, so a second number isn't always a correction. "Two more" and another
 * place add up, "no, two" changes it, and otherwise KoreFi asks. `sure`: a plain number is a correction (the last check).
 */
function addUp(c: StockCount, call: CountCall, said: Said[], sure = false): { all: Said[]; totals: Set<string>; ask?: string } {
  const all: Said[] = [];
  const totals = new Set<string>();
  let ask: string | undefined;
  const now = { ...c.pending, ...c.counts };
  const places = (call.places ??= {});
  for (const s of said) {
    const { key } = s.item;
    const n = inCountUnits(s);
    const place = s.place ?? (s.how === "add" ? undefined : call.here);
    // A unit that doesn't fit, or a yes to an odd number.
    if (n == null || s.keep) {
      all.push(s);
      continue;
    }
    const put = (total: number, split: Record<string, number>, first = false) => {
      places[key] = split;
      now[key] = total;
      const at = all.findIndex((x) => x.item === s.item);
      const one: Said = first ? s : { item: s.item, qty: total, unit: "", keep: false };
      if (at < 0) all.push(one);
      else all[at] = one;
    };
    const old = now[key];
    const split = places[key] ?? (old != null ? { [homeOf(s.item)]: old } : {});
    const at = place ?? homeOf(s.item);
    if (old == null) put(n, { [at]: n }, true);
    else if (s.how === "add") {
      put(round(old + n), { ...split, [at]: round((split[at] ?? 0) + n) });
      totals.add(key);
    } else if (place && !(place in split) && !(s.how === "set" && Object.keys(split).length < 2)) {
      put(round(old + n), { ...split, [place]: n });
      totals.add(key);
    } else if (place && Object.keys(split).length > 1) {
      if (split[place] === n) continue;
      put(round(old - split[place] + n), { ...split, [place]: n });
      totals.add(key);
    } else if (n === old) put(n, split, true);
    // An odd number that's waiting for a yes: this is the right one.
    else if (s.how === "set" || sure || key in c.pending) put(n, { [at]: n }, true);
    else if (!ask) {
      ask = againLine(c, s.item, n);
      call.again = { key, qty: n, ...(place && { place }) };
    }
  }
  return { all, totals, ask };
}

// ───────── Which pack size ─────────

const sizeLine = (i: StockItem, qty: number) => `${fmtNum(qty)} ${lower(i)}. Which pack size?`;
const NEVER_MIND = /\b(?:never ?mind|don't know|not sure|no idea|forget (?:it|that)|skip)\b/;

/**
 * "5 fried shallot" isn't written down until KoreFi knows which packs. This takes the answer: "300", "the small ones", "2 big and 3 small".
 * `said`: now known. `say`: what's still to ask, or that it's dropped. Null: this wasn't about it.
 */
function sizeAnswer(c: StockCount, call: CountCall, text: string, t: string): { said?: Said; say?: string } | null {
  const size = call.size ?? wrongSize(c, call, text, t);
  const item = byKey(c, size?.key);
  // "Fried garlic" … "300 grams": that one's.
  if (!size || !item || (call.asking && call.asking !== size.key)) return null;
  const about = itemOf(text.replace(/\b(?:big|bigger|large|larger|small|smaller|little)\b/gi, " "), c.items);
  if (about && about !== item) return null;
  const { qty, ...rest } = size;
  const known = (packs: Packs, how = rest.how): Said => ({ item, qty: gramsIn(packs), unit: "g", keep: false, packs, ...(how && { how }), ...(rest.place && { place: rest.place }) });
  // How many of each. With a size left out, the others are still to ask: "2 are big" of 5.
  const heard = readSpoken(text, c.items, item);
  const full = [...heard.said.filter((s) => s.item === item), ...heard.bare.map((b) => ({ item, ...b, keep: false }) as Said)].find((s) => s.packs || (s.unit && !needsSize(s) && Math.abs(s.qty - (sizeIn(text, item) ?? NaN)) > 0.01));
  const packs = full?.packs ?? readPacks(text, c.items, item);
  const one = sizeIn(text, item);
  if (packs) {
    const n = Object.values(packs).reduce((a, b) => a + b, 0);
    const left = round(qty - n);
    call.size = undefined;
    if (left > 0 && Object.keys(packs).length === 1 && !NO.test(t) && !/\b(?:only|just|total|in all|make|change)\b/.test(t)) call.size = { key: item.key, qty: left, how: "add", ...(rest.place && { place: rest.place }) };
    return { said: known(packs), ...(call.size && { say: sizeLine(item, left) }) };
  }
  if (one) {
    // Another number in it, so it isn't clear how many are that size.
    if ((t.replace(/\bnot (?:the |a )?\d+(?:\.\d+)?/g, " ").match(/\d+(?:\.\d+)?/g) ?? []).some((n) => ![qty, one, one / item.per].includes(Number(n))) && !/\b(?:lbs?|pounds?|oz|ounces?)\b/.test(t)) return { say: sizeLine(item, qty) };
    call.size = undefined;
    // "1500 grams", for five of 300: that's all of it.
    const each = item.sizes!.find((s) => !item.sizes!.includes(one) && Math.abs(s * qty - one) < 0.01);
    return { said: known({ [each ?? one]: qty }) };
  }
  if (full) {
    call.size = undefined;
    return { said: { ...full, ...rest, item } };
  }
  if (!/\d/.test(t) && (NO.test(t) || NEVER_MIND.test(t))) return ([call.size, call.asking] = [undefined, undefined]), { say: "OK." };
  return null;
}
/** "No, they're 300 gram packs", about the number just written down: as many, in the other size. */
function wrongSize(c: StockCount, call: CountCall, text: string, t: string): CountCall["size"] {
  const item = byKey(c, call.last);
  if (!item?.sizes || call.again || call.confirm || !(item.key in c.counts) || !/^(?:no|not|it's|they're|they are|those|these|actually|sorry|wrong|each|all)\b/.test(t)) return undefined;
  const now = Object.entries(call.packs?.[item.key] ?? {}).filter(([, n]) => n);
  const one = sizeIn(text, item);
  if (now.length !== 1 || !one || !item.sizes.includes(one)) return undefined;
  const nums = (t.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  return nums.every((n) => item.sizes!.includes(n) || n * item.per === one || n === Number(now[0][0])) ? { key: item.key, qty: now[0][1], how: "set" } : undefined;
}
const readPacks = (text: string, items: StockItem[], item: StockItem): Packs | undefined => {
  const r = readSpoken(`${lower(item)} ${text}`, items);
  return r.said.find((s) => s.item === item)?.packs;
};
/** Takes out what has no size yet, and asks. One at a time: only one item comes in two sizes. */
function askSize(c: StockCount, call: CountCall, heard: Said[]): string {
  const at = heard.findIndex(needsSize);
  if (at < 0) return "";
  const [s] = heard.splice(at, 1);
  const how = s.how ?? (call.size?.key === s.item.key ? call.size.how : undefined);
  const place = s.place ?? (how === "add" ? undefined : call.here);
  call.size = { key: s.item.key, qty: s.qty, ...(how && { how }), ...(place && { place }) };
  if (call.again?.key === s.item.key) call.again = undefined;
  return sizeLine(s.item, s.qty);
}
/** Which packs the saved number is made of, if they said: these alone, or on top of the ones before. */
function keepPacks(call: CountCall, item: StockItem, qty: number, heard: Said[]) {
  if (!item.sizes) return;
  const said = heard.filter((s) => s.item === item && s.packs).map((s) => s.packs!);
  const sum = (all: Packs[]) => all.reduce<Packs>((a, p) => (Object.entries(p).forEach(([k, n]) => (a[k] = round((a[k] ?? 0) + n))), a), {});
  const old = call.packs?.[item.key];
  const right = [sum(said), sum([...(old ? [old] : []), ...said])].find((p) => packsAre(item, qty, p));
  call.packs = { ...call.packs };
  if (right) call.packs[item.key] = right;
  else delete call.packs[item.key];
}
/** Whether these packs add up to this count. */
export const packsAre = (item: StockItem, qty: number, p?: Packs) => !!p && Object.keys(p).length > 0 && Math.abs(gramsIn(p) - qty * item.per) <= item.per * 0.0051;

/** Saves the count as it is, so "scratch that" can go back to it. */
function remember(c: StockCount, call: CountCall) {
  const now = { counts: { ...c.counts }, pending: { ...c.pending }, places: structuredClone(call.places ?? {}), na: { ...c.na }, notes: [...(c.notes ?? [])], last: call.last };
  return () => {
    if (JSON.stringify([now.counts, now.pending, now.na, now.notes]) !== JSON.stringify([c.counts, c.pending, c.na ?? {}, c.notes ?? []])) call.undo = [...(call.undo ?? []), now].slice(-5);
  };
}

const SCRATCH = /\b(?:scratch|undo|delete|erase|cancel|forget|remove|strike) (?:that|it|this|the last(?: number)?)\b|^undo$|\btake (?:that|it) (?:off|out|back)\b/;
const TAKE_OFF = /\b(?:take off|remove|delete|erase|clear|scratch) (?:the )?/;
const LESS = /\b(?:take|remove|minus|subtract|less)(?: away| off)? (\d+(?:\.\d+)?)\b/;
const VAGUE = /\b(?:almost|nearly|barely|practically|about) (?:empty|full|out|gone|finished|done|none)\b|\b(?:a )?(?:little|bit|tiny bit)(?: bit)? (?:left|of)\b|\b(?:running )?low on\b|\b(?:some|a few) left\b/;
const BAD = /\b(?:bad|spoiled|spoilt|rotten|expired|mou?ldy|went off|gone off|throw(?:ing|n)? (?:it|them|away|out))\b/;
const PREPARED = /\bmarinat|\bshredded\b|\bbbq\b|\bbarbecue|\bcooked\b|\bfried (?:chicken|thighs?|breasts?)\b/;
const SAME = /\b(?:same as (?:yesterday|last time|before)|hasn't changed|didn't change|haven't changed|no change|unchanged)\b/;
const ELSE = /\b(?:everything|all) else\b|\b(?:all )?the (?:rest|others|other ones)\b/;
const NOTHING = /\b(?:0|none|empty|out|gone|nothing)\b/;
const RANGE = /\b(\d+(?:\.\d+)?) (?:or|to|or maybe) (\d+(?:\.\d+)?)\b/;
const PLACE_DONE = /\b(?:done|finished|complete)\b|\bthat(?:'s| is|s) (?:it|all|everything)\b|\b(?:nothing|0) (?:else|more)\b/;
const PLACE_EMPTY = /\b(?:0|none|nothing|empty)\b/;

// Not counted today, which isn't zero: "cilantro NA", "we don't carry tofu".
const NOT_TODAY = /\bna\b|\bn\/a\b|\bnot applicable\b|\bnot (?:for )?today\b|\b(?:don't|do not|doesn't|no longer|never) (?:carry|use|stock|sell|apply|need to count)\b/;

// Things for the manager: "we need more cornstarch", "tell the manager the fridge is warm", "out of oyster sauce".
const LEAD = "^(?:(?:hey|hi|also|and|oh|ok|okay|so|korefi|please|but|well|can you|could you)[, ]+)*";
const NEED = new RegExp(`${LEAD}(?:(?:we|i|they|the kitchen|kitchen|the bar)(?:'re| are| is|'ll| will| also| really| urgently| still)* (?:need|needs)|(need)) (.+)`);
/** "I need to check", "we need you", "need a hand". */
const NOT_A_NEED = /^(?:to (?!(?:order|reorder|buy|get|restock)\b)|(?:you|your|it|that|this|them|a hand|a break|a minute|help|today's|more time)\b|(?:0 |a |some |more )?(?:time|help|hand)\b)|\b(?:minutes?|seconds?|hours?|people)\b/;
const OTHERS = /\btable \d|\bticket\b|\bto go\b|\bcovers\b|\borders? up\b/;
const TELL = new RegExp(`${LEAD}(?:(?:(?:make|add|leave|write|take) )?(?:a )?note(?: that| down)?|(?:tell|let) (?:the |my |our )?(?:manager|boss|chef|shift lead|marcus)(?: know)?(?: that)?)[:, ]+(\\S.*)$`, "i");
const OUT_OF = new RegExp(`${LEAD}(?:(?:we|the kitchen)(?:'re| are| is)? )?(?:(?:all |completely )?out of|0|no more|ran out of|running (?:out of|low on)|low on) (?:the )?([a-z].*)$`);
const IS_OUT = /^(?:the )?([a-z][a-z' ]*?) (?:0|(?:is |are )?(?:all )?(?:out|gone))$/;

/** Main 2, the fridge. */
const placeName = (p: string) => (/^main/.test(p) ? cap(p) : `the ${p}`);
const inPlace = (p: string) => `${/^main|shelf|^line$/.test(p) ? "On" : "In"} ${placeName(p)}`;

/** Something for the manager, once. */
function note(c: StockCount, text: string) {
  const clean = cap(text.replace(/\s+/g, " ").replace(/[\s.,;!]+$/, "").trim()).slice(0, 200);
  if (clean && !(c.notes ??= []).includes(clean) && c.notes.length < 20) c.notes.push(clean);
}

/** Not here today: no number, and not missing. */
function notToday(c: StockCount, i: StockItem) {
  for (const from of [c.counts, c.pending, c.call?.places ?? {}, c.call?.said ?? {}]) delete from[i.key];
  (c.na ??= {})[i.key] = true;
  if (!c.call) return;
  for (const k of ["asking", "confirm", "last"] as const) if (c.call[k] === i.key) c.call[k] = undefined;
  if (c.call.again?.key === i.key) c.call.again = undefined;
  if (c.call.size?.key === i.key) c.call.size = undefined;
}

/**
 * What isn't simply an item and its number: taking one back, a mix-up, a range, spoiled stock, "everything else is zero".
 * `say`: what KoreFi says about it. `rest`: what's left to read as counts. `asking`: the item its question is about. `less`: to take off afterwards.
 */
function aside(c: StockCount, call: CountCall, heard: string, raw: string): { say: string[]; rest: string; asking?: string; less: { item: StockItem; qty: number }[] } | null {
  const text = heard.replace(/\bn\. ?a\b\.?|\bN A\b/gi, (w) => (w === "n a" ? w : "not applicable")).replace(/(\d) (?=[a-z ]+ (?:n\/a|na|not applicable|not today)\b)/gi, "$1, ");
  const say: string[] = [];
  const less: { item: StockItem; qty: number }[] = [];
  let noting = false;
  /** Kept in their own words. In another language, all of what they said. */
  const forManager = (words: string, part: string, reply = "Noted for your manager.") => {
    note(c, call.lang && call.lang !== "en" ? raw : words);
    if (!say.includes(reply)) say.push(reply);
    noting = /,\s*$/.test(part);
    return false;
  };
  let asking: string | undefined;
  let about: StockItem | undefined;
  const last = byKey(c, call.last);
  const drop = (i: StockItem) => {
    for (const from of [c.counts, c.pending, call.places ?? {}, call.said ?? {}]) delete from[i.key];
    if (call.last === i.key) call.last = undefined;
    if (call.size?.key === i.key) call.size = undefined;
  };
  const rest = text.split(/(?<=[.!?;,\n])(?!\d)/).filter((part) => {
    const t = digits(part).replace(/[.!?,;\s]+$/, "").trim();
    // "Main 2" is a place, and not a number.
    const nums = t.replace(PLACES, " ").match(/\d+(?:\.\d+)?/g) ?? [];
    const item = itemOf(part.replace(/\b(?:bad|spoiled|rotten|marinated|marinating|zero|same|yesterday|scratch|almost|nearly|empty)\b/gi, " "), c.items);
    about = item ?? about;
    // "We need water, coke, green peas": the rest of the list goes in the same note.
    if (noting && t && !(item && nums.length)) {
      noting = /,\s*$/.test(part);
      if (!call.lang || call.lang === "en") {
        const before = c.notes?.pop();
        note(c, `${before ? `${before}, ` : ""}${part.trim()}`);
      }
      return false;
    }
    noting = false;
    const told = TELL.exec(part.trim());
    // "Note tofu is 5" is a count.
    if (told && !(item && nums.length && /\bnote\b/.test(t))) return forManager(told[1], part);
    const need = NEED.exec(t);
    if (need && !NOT_A_NEED.test(need[2]) && !OTHERS.test(t) && (!need[1] || call.chat || !nums.length)) return forManager(part.trim().replace(new RegExp(LEAD, "i"), ""), part);
    if (SCRATCH.test(t) && !nums.length && !(item && TAKE_OFF.test(t))) {
      call.again = undefined;
      // Not written down yet, so there's nothing else to take back.
      if (call.size) return ([call.size, call.asking] = [undefined, undefined]), say.push("OK."), false;
      const back = call.undo?.pop();
      if (!back) return say.push("There's nothing to undo."), false;
      const changed = c.items.filter((i) => (c.counts[i.key] ?? c.pending[i.key]) !== (back.counts[i.key] ?? back.pending[i.key]) || i.key in (c.na ?? {}) !== i.key in (back.na ?? {}));
      if ((c.notes?.length ?? 0) > (back.notes?.length ?? 0)) say.push("Took off the note.");
      [c.counts, c.pending, c.na, c.notes, call.places, call.last, call.confirm, call.loose] = [back.counts, back.pending, back.na ?? {}, back.notes ?? [], back.places, back.last, undefined, undefined];
      const gone = changed.filter((i) => !(i.key in c.counts));
      if (gone.length) say.push(`Took off ${few(gone, `${gone.length} items`)}.`);
      for (const i of changed.filter((x) => x.key in c.counts)) say.push(`${cap(lower(i))} is back to ${amountText(i, c.counts[i.key])}.`);
      return false;
    }
    if (NOT_TODAY.test(t) && !nums.length) {
      const all = part.split(/\band\b|&/i).flatMap((p) => itemOf(p, c.items) ?? []);
      const which = all.length ? all : [byKey(c, call.asking)].filter((i) => i != null);
      for (const i of which) notToday(c, i);
      const { same } = fits(t.replace(NOT_TODAY, " "), c.items);
      if (!which.length && same.length < c.items.length) say.push(`Which one, ${same.map(lower).join(" or ")}?`);
      return false;
    }
    // "Two less than yesterday", "less than five": not a number to write down.
    if (item && /\b(?:less|fewer|more) than\b/.test(t)) return say.push(question(item)), (asking = item.key), false;
    const some = LESS.exec(t);
    const from = item ?? last;
    if (some && from && from.key in c.counts && !/\bcase/.test(t)) return less.push({ item: from, qty: Number(some[1]) }), false;
    // "Minus 2 tofu", before there's a number to take it from.
    if (some && item && !/\bcase/.test(t) && /\b(?:minus|subtract|off|away)\b/.test(t)) return say.push(question(item)), (asking = item.key), false;
    if (item && !nums.length && TAKE_OFF.test(t)) {
      say.push(item.key in c.counts || item.key in c.pending ? `Took off ${lower(item)}.` : "OK.");
      return drop(item), false;
    }
    // "5 fried shallot. Which pack size?" "No, that was fried garlic."
    const meant = /\b(?:that was|that's|that is|it was|it's|those (?:were|are)|i meant?|supposed to be)\b/;
    if (call.size && item && item.key !== call.size.key && !nums.length && meant.test(t)) {
      const { qty } = call.size;
      call.size = undefined;
      c.counts[item.key] = qty;
      (call.places ??= {})[item.key] = { [homeOf(item)]: qty };
      call.last = item.key;
      return say.push(`Moved ${fmtNum(qty)} to ${lower(item)}.`), false;
    }
    // "Chicken breast 5." "No, that was thigh."
    if (last && item && item !== last && !nums.length && last.key in c.counts && meant.test(t)) {
      const n = c.counts[last.key];
      const back = call.undo?.at(-1);
      drop(last);
      if (back && last.key in back.counts) [c.counts[last.key], (call.places ??= {})[last.key]] = [back.counts[last.key], back.places[last.key]];
      c.fixed++;
      if (item.sizes) {
        call.size = { key: item.key, qty: n };
        return say.push(sizeLine(item, n)), false;
      }
      c.counts[item.key] = n;
      (call.places ??= {})[item.key] = { [homeOf(item)]: n };
      call.last = item.key;
      return say.push(`Moved ${fmtNum(n)} to ${lower(item)}.`), false;
    }
    if (PREPARED.test(t) && /\b(?:chicken|thighs?|breasts?)\b/.test(t)) return say.push("Marinated chicken is counted later, so I left it out."), false;
    if (ELSE.test(t) && NOTHING.test(t)) {
      // "Everything else in the freezer is zero": only what's kept there.
      const there = placeIn(part);
      const left = missing(c).filter((i) => !there || keptIn(i, there));
      for (const i of left) c.counts[i.key] = 0;
      return left.length && say.push(`I put zero for ${few(left, there ? `all ${left.length}` : `the other ${left.length}`)}.`), false;
    }
    // Something the count doesn't have, and it's gone: the manager should know.
    const gone = !item && (OUT_OF.exec(t) ?? IS_OUT.exec(t))?.[1];
    const other = gone ? readSpoken(`${gone} 1`, c.items) : undefined;
    if (other?.unknown.length && !other.said.length && !other.unclear.length && !/^(?:everything|everybody|everyone|all|time|order|luck|breath)\b/.test(other.unknown[0])) return forManager(`${/\blow on\b/.test(t) ? "Low on" : "Out of"} ${other.unknown[0]}`, part, `${cap(other.unknown[0])} isn't on the list, so I noted it for your manager.`);
    if (SAME.test(t)) {
      if (!item) return say.push("I need today's numbers."), false;
      if (c.prev && item.key in c.prev) return (c.counts[item.key] = c.prev[item.key]), (call.last = item.key), false;
      say.push(`I don't have the last count for ${lower(item)}. ${question(item)}`);
      return (asking = item.key), false;
    }
    if (BAD.test(t) && about) {
      const it = about;
      const bad = Number(nums.at(-1) ?? NaN);
      // "3 bags but one is bad" is two good ones. "3 bags" and "one is bad" may be said apart.
      if (nums.length > 1 && Number(nums[0]) >= bad) {
        less.push({ item: it, qty: bad });
        return true;
      }
      if (Number.isFinite(bad) && (it.key in c.counts || new RegExp(`\\d`).test(text.slice(0, text.indexOf(part))))) return less.push({ item: it, qty: bad }), false;
      say.push(`How many good ${unitName(it) ? `${unitName(it)} of ` : ""}${lower(it)}?`);
      return (asking = it.key), false;
    }
    if (item && !nums.length && VAGUE.test(t)) {
      say.push(`About how much ${lower(item)}? A quarter, or a half?`);
      return (asking = item.key), false;
    }
    const range = RANGE.exec(t);
    const ranged = item ?? byKey(c, call.asking);
    if (range && ranged && Number(range[2]) > Number(range[1])) {
      say.push(`Is ${lower(ranged)} ${range[1]} or ${range[2]}?`);
      return (asking = ranged.key), false;
    }
    // "The freezer is done": only what's kept there.
    const place = placeIn(part);
    if (place && nums.every((n) => n === "0") && !item) {
      const there = missing(c).filter((i) => keptIn(i, place));
      if (!PLACE_DONE.test(t) && PLACE_EMPTY.test(t)) {
        // One wrong word would zero a whole fridge, so it's asked first.
        call.here = undefined;
        if (!there.length) return false;
        call.empty = there.map((i) => i.key);
        return say.push(`Put zero for ${few(there, `all ${there.length} items`)}?`), false;
      }
      if (!PLACE_DONE.test(t)) {
        if (!/\b(?:back|later|skip|going|go|check|open|close|door)\b/.test(t.replace(/\bin the back\b/, ""))) call.here = place;
        return false;
      }
      call.here = undefined;
      if (there.length) say.push(`${inPlace(place)}, I still need ${still(c, place)}.`);
      // A message gets an answer. On a call, silence is fine.
      else if (call.chat) say.push("OK.");
      return false;
    }
    return true;
  });
  // "Scratch that, six" said in one go is a correction.
  const words = rest.join("").replace(new RegExp(SCRATCH.source, "gi"), "no, ").replace(/\b(?:but|and|,)?\s*(?:\w+|\d+)(?: of (?:them|those))? (?:(?:bags?|units?|bundles?) )?(?:is|are|was|were|went|has gone|have gone) (?:bad|spoiled|rotten|expired|mou?ldy|off)\b/gi, " ");
  return say.length || less.length || words !== heard ? { say, rest: words.trim(), asking, less } : null;
}
/** Spoiled ones and "take 2 off", once the rest is saved. */
function takeOff(c: StockCount, call: CountCall, less: { item: StockItem; qty: number }[]): string[] {
  return less.map(({ item, qty }) => {
    // Two packs bad, or two taken off: which size decides how much that is.
    if (item.sizes) {
      call.size = undefined;
      call.asking = item.key;
      return question(item);
    }
    const n = round((c.counts[item.key] ?? 0) - qty);
    if (n < 0 || !(item.key in c.counts)) return `How many good ${unitName(item) ? `${unitName(item)} of ` : ""}${lower(item)}?`;
    c.counts[item.key] = n;
    call.places = { ...call.places, [item.key]: { [homeOf(item)]: n } };
    call.last = item.key;
    return inAll(c, item);
  });
}

const REST = "Tell me the rest, in any order.";

/** A count saved on a phone before they could say the whole list: it carries on that way, not with a question for each item. */
export function listFromNow(c: StockCount) {
  if (!c.call || c.call.live) return;
  c.call.live = true;
  if (!missing(c).length || c.call.confirm || c.call.checking) return;
  c.call.listing = true;
  c.call.asking = undefined;
}

/** A count saved on a phone before the list changed: it carries on with today's items, and their numbers. */
export function toTodaysList(c: StockCount, items: StockItem[]) {
  c.items = items;
  c.na ??= {};
  c.notes ??= [];
  const on = (key?: string) => !!key && items.some((i) => i.key === key);
  for (const saved of [c.counts, c.pending, c.na]) for (const key of Object.keys(saved)) if (!on(key)) delete saved[key];
  if (!c.call) return;
  for (const k of ["asking", "confirm", "last"] as const) if (!on(c.call[k])) c.call[k] = undefined;
  if (!on(c.call.size?.key)) c.call.size = undefined;
}

/** What's left, named together and never asked one by one: they say it in any order, or finish without it. */
function listRest(c: StockCount, call: CountCall): string {
  call.listing = true;
  return `I still need ${still(c)}. ${REST}`;
}
/** Out of the list, for a yes or no: an odd number, or the whole count. */
function check(c: StockCount, call: CountCall): string {
  call.listing = false;
  call.loose = undefined;
  return next(c, call);
}
/** They say that's all: an odd number is checked, then what's left is named once. The second time, it's finished without it. */
function listDone(c: StockCount, call: CountCall, now: Date): { say: string; end: boolean } {
  // A second number they haven't settled: asked once more, then the first one stays.
  const twice = byKey(c, call.again?.key);
  if (twice && call.again && !call.rest) {
    call.rest = true;
    return { say: againLine(c, twice, call.again.qty), end: false };
  }
  call.again = undefined;
  const unsized = byKey(c, call.size?.key);
  if (unsized && call.size && !call.rest) {
    call.rest = true;
    return { say: sizeLine(unsized, call.size.qty), end: false };
  }
  call.size = undefined;
  if (call.rest && !Object.keys(c.pending).length && missing(c).length) return finish(c, now);
  if (missing(c).length) call.rest = true;
  return { say: check(c, call), end: false };
}

/**
 * Something said while they go down the list. KoreFi says nothing unless a number would be lost, so `say` is mostly empty.
 * People pause between a name and its number, so either one waits for the other: `asking` (a name), `loose` (a number).
 */
function listTurn(c: StockCount, call: CountCall, text: string, t: string, raw: string, now: Date): { say: string; end: boolean } {
  const more = (say: string) => ({ say, end: false });
  const sized = sizeAnswer(c, call, text, t);
  if (sized && !sized.said) return more(sized.say ?? "");
  // An odd number was just questioned, while they carry on with the list.
  const odd = byKey(c, call.confirm);
  const named = byKey(c, call.asking) ?? odd;
  const last = byKey(c, call.last);
  const { said, bare, unknown, unclear, waiting } = sized?.said ? { said: [sized.said], bare: [], unknown: [], unclear: [], waiting: undefined } : readSpoken(text, c.items, named);
  // "Add 2, or change it to 2?"
  const twice = byKey(c, call.again?.key);
  if (twice && call.again && !said.some((s) => s.item !== twice) && !unclear.length && !unknown.length) {
    const { qty, place } = call.again;
    const n = said.length ? inCountUnits(said[0]) : bare.length ? inCountUnits({ item: twice, keep: false, ...bare[0] }) : undefined;
    const add = /\b(?:add|more|both|another|extra|together|in all)\b/.test(t);
    const set = /\b(?:change|replace|instead|make|just|only|correct|should|total|now)\b/.test(t);
    const old = c.counts[twice.key] ?? 0;
    if (call.again.yes && YES.test(t) && n == null) [said[0], call.again] = [{ item: twice, qty, unit: "", keep: true, how: "set" }, undefined];
    else if (n == null && !add && !set && (NO.test(t) || /\b(?:leave|keep|neither)\b/.test(t))) return (call.again = undefined), more("OK.");
    if (call.again && (add || set || n != null)) {
      call.again = undefined;
      const { unit, packs } = n == null ? { unit: "", packs: undefined } : (said[0] ?? bare[0] as Said);
      // Grams stay grams: a number alone doesn't say which packs.
      const as = twice.sizes && !(n != null && needsSize({ item: twice, qty: n, unit, keep: false })) ? (x: number) => ({ qty: round(x * twice.per), unit: "g", packs }) : (x: number) => ({ qty: x, unit: "" });
      said.splice(0, said.length, { item: twice, keep: false, ...(add && !set && (n == null || n !== round(old + qty)) ? { ...as(n ?? qty), how: "add" as const, ...(place && { place }) } : { ...as(n ?? qty), how: "set" as const }) });
      bare.length = 0;
    }
  } else if (said.some((s) => s.item === twice)) call.again = undefined;
  if (odd && !bare.length && !said.some((x) => x.item === odd) && (YES.test(t) || NO.test(t))) {
    call.confirm = undefined;
    if (YES.test(t)) said.push({ item: odd, qty: c.pending[odd.key], unit: "", keep: true });
    else {
      delete c.pending[odd.key];
      if (!said.length) {
        call.asking = odd.key;
        return more(question(odd));
      }
    }
  }
  const heard: Said[] = [...said];
  // "Tofu 4 cases." "Plus 7." and "Tofu 7." "No, 8." are about the number just written down.
  let quiet = "";
  if (last && last.key in c.counts && !named && !call.loose && bare.length === 1 && !said.length) {
    if (bare[0].how === "add" || /^and \d/.test(t)) {
      // "Plus 7" carries on from the cases, so it isn't said back. Another unit is.
      if (!bare[0].unit) quiet = last.key;
      heard.push({ item: last, ...bare.shift()!, keep: false, how: "add" });
    } else if (bare[0].how === "set" || /^(?:no|sorry|actually|wait|i mean|make (?:that|it)|change (?:it|that))\b/.test(t)) heard.push({ item: last, ...bare.shift()!, keep: false, how: "set" });
  }
  if (named && bare.length && !said.some((s) => s.item === named)) heard.unshift({ item: named, ...bare.shift()!, keep: false });
  // "Six." "Which item is that for?" "Whole milk."
  let later = waiting;
  if (!heard.length && !bare.length && !unclear.length && waiting && call.loose) {
    heard.push({ item: waiting, ...call.loose, keep: false });
    later = undefined;
  }
  if (!heard.length && !bare.length && !unclear.length && !unknown.length) {
    if (waiting) call.asking = waiting.key;
    else if (FINISH.test(t)) return listDone(c, call, now);
    else if (REPEAT.test(t)) return more(REST);
    // Anything else is the kitchen talking.
    return more("");
  }
  const which = askSize(c, call, heard) || sized?.say;
  // Everything about it is known now.
  if (!which && call.size && heard.some((s) => s.item.key === call.size!.key)) call.size = undefined;
  call.asking = later?.key ?? (which ? call.size?.key : undefined);
  call.loose = undefined;
  const { all, totals, ask } = addUp(c, call, heard);
  const lines: string[] = [];
  const before = { ...c.pending, ...c.counts };
  const sizes: string[] = [];
  for (const r of applyCounts(c, all, tooMany(c))) {
    if (r.is === "saved") {
      noted(call, r.item.key, before[r.item.key], r.qty, raw);
      keepPacks(call, r.item, r.qty, heard);
      call.last = r.item.key;
      if (r.item === odd) call.confirm = undefined;
      // A different number for something already counted is said back, so a mishearing doesn't pass unnoticed.
      if (totals.has(r.item.key)) lines.push(...(r.item.key === quiet ? [] : [inAll(c, r.item)]));
      else if (r.changed) lines.push(`Changed ${lower(r.item)} to ${amountText(r.item, r.qty)}.`);
      // What several packs come to is the one thing they can't see on the shelf.
      else if (r.item.sizes ? heard.some((s) => s.item === r.item && s.packs) : r.from) sizes.push(`${amountText(r.item, r.qty)} of ${lower(r.item)}`);
    } else if (r.is === "odd") {
      // In a message the whole count is checked after it: see below.
      if (!call.chat && !call.confirm) {
        call.confirm = r.item.key;
        lines.push(oddLine(c, r.item));
      }
    } else if (r.is === "unit") {
      // A case of something that comes singly, a quart of herbs: only they can see how many that is.
      lines.push(question(r.item));
      call.asking = r.item.key;
    }
  }
  // "300 g of fried garlic": what that comes to.
  if (new RegExp(GONE_86.source).test(t)) for (const s of said) if (s.qty === 0) lines.push(`${cap(lower(s.item))} is zero.`);
  if (sizes.length) lines.unshift(`That's ${names(sizes)}.`);
  if (unknown.length) lines.push(`${cap(unknown[0])} isn't on the list.`);
  if (which) return more([...lines, which].join(" "));
  if (ask) return more([...lines, ask].join(" "));
  // One question at a time, and the number is kept for the answer.
  if (unclear.length) {
    const { items, ...amount } = unclear[0];
    call.loose = amount;
    call.asking = undefined;
    return more([...lines, `Is ${fmtNum(amount.qty)} for ${items.map(lower).join(" or ")}? Say the name with the number.`].join(" "));
  }
  if (bare.length === 1) {
    call.loose = bare[0];
    call.asking = undefined;
    return more([...lines, "Which item is that for?"].join(" "));
  }
  if (bare.length) return more([...lines, "I heard more than one number. Say the name with the number."].join(" "));
  if (!call.confirm && !call.asking && ((!missing(c).length && !call.size) || FINISH.test(t))) {
    const done = listDone(c, call, now);
    return { ...done, say: [...lines, done.say].join(" ") };
  }
  // A message is complete, so nobody is interrupted by checking its odd number now.
  if (!lines.length && !later && call.chat && Object.keys(c.pending).length) return more(check(c, call));
  return more(lines.join(" ") || (odd && YES.test(t) && !(odd.key in c.pending) ? "OK." : ""));
}

type Turn = { say: string; end: boolean; /** A question the count can't answer: for the AI. */ ask?: string };
/**
 * One thing said on the call → what KoreFi says back. `end`: that was the last line. Questions are answered and never taken for
 * a count. `own`: the live voice answers those by itself, so nothing is said about them here.
 */
export function countCallTurn(c: StockCount, words: string, now: Date, own = false): Turn {
  const raw = words.trim();
  const { call } = c;
  if (!call?.live) return oneTurn(c, raw, now, own);
  const lang = langOf(raw, call.lang);
  const stop = call.endedAt ? null : stopIn(raw, lang);
  if (stop?.is === "hush") return { say: "", end: false };
  if (stop) {
    if (stop.before) oneTurn(c, stop.before, now, true);
    call.lang = lang;
    return finish(c, now);
  }
  // "Three hundred" … "grams": read again as one, from the count as it was.
  const { cut } = call;
  const text = toEnglish(raw, lang);
  if (cut && now.getTime() - cut.at < 10_000 && carriesOn(cut.text, text, c.items)) {
    const heard = [c.heard, c.voice];
    Object.assign(c, JSON.parse(cut.before) as StockCount, { items: c.items });
    [c.heard, c.voice] = heard;
    return oneTurn(c, `${cut.text.replace(/[.,;!\s]+$/, "")} ${text}`, now, own);
  }
  const before = JSON.stringify({ ...c, items: [], call: { ...call, cut: undefined } });
  const r = oneTurn(c, raw, now, own);
  if (c.call) c.call.cut = !c.call.endedAt && /\d[.,;!\s]*$/.test(digits(text)) ? { text, at: now.getTime(), before } : undefined;
  return r;
}

const PUT_DOWN = /\b(?:put|write|add|save|mark|note|count|use|take) (?:it|that|them|those)\b|\bgo ahead\b|\bplease do\b|\bdo (?:it|that)\b/;
function oneTurn(c: StockCount, raw: string, now: Date, own: boolean): Turn {
  if (c.call) c.call.lang = langOf(raw, c.call.lang);
  const text = toEnglish(raw, c.call?.lang ?? "en");
  // "Put zero for ground pork?" "Yes." Anything else leaves it as it was.
  const empty = c.call?.empty;
  if (c.call && empty) {
    c.call.empty = undefined;
    const t = digits(text).trim();
    if (YES.test(t) || PUT_DOWN.test(t)) {
      const kept = remember(c, c.call);
      for (const i of missing(c).filter((x) => empty.includes(x.key))) [c.counts[i.key], (c.call.said ??= {})[i.key]] = [0, raw];
      kept();
      const more = text.replace(/^[\s,.]*(?:\w+[\s,.!]*)/, "");
      if (/[1-9]/.test(digits(more)) || itemOf(more, c.items)) return turn(c, more, raw, now);
      c.call.lastAt = now.getTime();
      return { say: allCounted(c) && !c.call.again && !c.call.size ? (c.call.listing ? listDone(c, c.call, now).say : next(c, c.call)) : "", end: false };
    }
    if (NO.test(t) && !/\d/.test(t)) return { say: "OK.", end: false };
  }
  // "600 grams of garlic is 2 units. Want me to put that down?" "Yes."
  const offer = c.call?.offer;
  const offered = byKey(c, offer?.key);
  if (c.call) [c.call.offer, c.call.asked] = [undefined, false];
  if (offer && offered && !c.call!.confirm && !c.call!.again && !/\d/.test(digits(text)) && (YES.test(digits(text)) || PUT_DOWN.test(digits(text)))) return turn(c, `${lower(offered)} ${offered.sizes ? `${round(offer.qty * offered.per)} grams` : fmtNum(offer.qty)}`, raw, now);
  const { counts, asked } = REPEAT.test(digits(text).replace(/[.!?,\s]+$/, "").trim()) ? { counts: text, asked: "" } : splitQuestions(text);
  if (!asked || !c.call) return turn(c, text, raw, now);
  const heard = readSpoken(counts, c.items);
  const first: Turn = heard.said.length || heard.bare.length || heard.unclear.length || heard.unknown.length ? turn(c, counts, raw, now) : { say: "", end: false };
  c.call.lastAt = now.getTime();
  const known = answerFromCount(c, asked, byKey(c, c.call.asking ?? c.call.confirm ?? c.call.last));
  c.call.offer = known?.offer;
  c.call.asked = true;
  // "How big is a bag of pork?" "Ten pounds." "OK, three."
  if (c.call.listing && !c.call.loose && !c.call.confirm && known?.item && !(known.item.key in c.counts)) c.call.asking = known.item.key;
  if (own) return first;
  return { ...first, say: [first.say, known?.say].filter(Boolean).join(" "), ...(!known && { ask: asked }) };
}

const CLAIM = /\b(?:got|put|noted|saved|set|changed|updated|marked|wrote|written|recorded|logged|counted|down|now at|you have|i have|that makes|in all|total)\b/;
/**
 * What the live voice said in its own words. The app alone writes the numbers down, so if the voice says a count that isn't on the
 * screen, the two are brought together: an item with no number gets it, and a different number is asked about.
 */
export function voiceSaid(c: StockCount, words: string, now: Date): Turn {
  const { call } = c;
  const quiet = { say: "", end: false };
  if (!call || call.endedAt || call.confirm || call.again || call.empty || call.size) return quiet;
  const text = toEnglish(words, langOf(words, call.lang));
  for (const s of text.split(/(?<=[.!?])\s+/)) {
    const t = digits(s);
    // A question, a size, or how much one amount is in another: not something counted.
    if (/\?\s*$/.test(s) || /\b(?:each|per|equals?|holds?|comes?|kept|if|would|how|same as|added|add|left|more)\b|\b(?:an?|1) (?:bag|unit|bundle|case|kilo|pound)s? (?:of [a-z ]+ )?(?:is|has|weighs)\b/.test(t)) continue;
    const { said } = readSpoken(s, c.items);
    // After a question, "2 units of garlic" is the answer, unless it says it's been written down.
    if (!said.length || (call.asked && !/\b(?:got|put|noted|saved|set|changed|updated|marked|wrote|written|recorded|logged)\b/.test(t))) continue;
    if (!CLAIM.test(t) && said.length === 1 && t.replace(/[^a-z ]/g, " ").trim().split(/\s+/).length > 8) continue;
    for (const one of said) {
      // Without a size it isn't an amount.
      if (needsSize(one)) continue;
      const n = inCountUnits(one);
      const { key } = one.item;
      const is = c.pending[key] ?? c.counts[key];
      if (n == null || n === is) continue;
      if (is != null) {
        call.again = { key, qty: n, yes: true };
        return { say: `I have ${lower(one.item)} at ${amountText(one.item, is)}. Change it to ${shortAmount(one.item, n)}?`, end: false };
      }
      const kept = remember(c, call);
      const [r] = applyCounts(c, [{ item: one.item, qty: n, unit: "", keep: false }], tooMany(c));
      keepPacks(call, one.item, n, [one]);
      kept();
      if (r.is === "odd") return (call.confirm = key), { say: oddLine(c, one.item), end: false };
      call.last = key;
      if (call.asking === key) call.asking = undefined;
      call.places = { ...call.places, [key]: { [homeOf(one.item)]: n } };
      noted(call, key, undefined, n, words);
    }
  }
  call.lastAt = now.getTime();
  return quiet;
}

/** One thing said that isn't a question: first what needs its own handling, then the counts in it. */
function turn(c: StockCount, text: string, raw: string, now: Date): Turn {
  const { call } = c;
  if (!call || call.endedAt || !call.live) return counts(c, text, raw, now);
  const kept = remember(c, call);
  const scratched = call.undo?.length ?? 0;
  const a = aside(c, call, text, raw);
  if (!a) {
    const r = counts(c, text, raw, now);
    kept();
    return r;
  }
  call.lastAt = now.getTime();
  const listing = !!call.listing;
  // "No, that was fried shallot": the "no" is part of it, and not an answer to which size.
  const only = !!call.size && a.say.length > 0 && !/\d/.test(digits(a.rest));
  const r: Turn = /[a-z0-9]{2,}|\d/i.test(a.rest) && !only ? counts(c, a.rest, raw, now) : { say: "", end: false };
  // "The fridge is done, that's all": what's left is said once.
  const lines = [...a.say.filter((l) => !(/, I still need /.test(l) && r.say.includes("I still need"))), ...takeOff(c, call, a.less)];
  if (call.empty) return { say: [r.say, ...lines].filter(Boolean).join(" "), end: r.end };
  for (const i of c.items) if (a.less.some((l) => l.item === i) || ((i.key in c.counts || i.key in (c.na ?? {})) && !(call.said ?? {})[i.key])) (call.said ??= {})[i.key] = raw;
  if ((call.undo?.length ?? 0) >= scratched) kept();
  if (a.asking) [call.asking, call.checking] = [a.asking, false];
  if (r.end || a.asking) return { say: [r.say, ...lines].filter(Boolean).join(" "), end: r.end };
  // Everything has a number now, or something lost its number during the last check.
  if (!r.say && (listing ? allCounted(c) && !call.again && !call.size : !call.size)) {
    const then = listing ? listDone(c, call, now).say : allCounted(c) ? ((call.checking = true), "Is everything else right?") : next(c, call);
    return { say: [...lines, then].join(" "), end: false };
  }
  return { say: [...lines, r.say].filter(Boolean).join(" "), end: false };
}

function counts(c: StockCount, text: string, raw: string, now: Date): Turn {
  if (!c.call) return { say: startCall(c, now), end: false };
  // More after they finished: it carries on, and this counts.
  if (c.call.endedAt) {
    const { live, chat } = c.call;
    startCall(c, now, live);
    c.call.chat = chat;
  }
  const call = c.call;
  call.lastAt = now.getTime();
  const t = digits(text).replace(/[.!?,\s]+$/, "").trim();
  if (call.listing) {
    if (!t) return { say: "", end: false };
    c.heard++;
    c.voice++;
    return listTurn(c, call, text, t, raw, now);
  }
  if (!t) return { say: next(c, call), end: false };
  c.heard++;
  c.voice++;
  const more = (say: string) => ({ say: `${say} ${next(c, call)}`.trim(), end: false });
  const odd = byKey(c, call.confirm);
  const asked = byKey(c, call.asking) ?? odd;
  const sized = sizeAnswer(c, call, text, t);
  if (sized && !sized.said) return sized.say === "OK." ? more("OK.") : { say: sized.say ?? "", end: false };
  const { said, bare: alone, unknown, unclear } = sized?.said ? { said: [sized.said], bare: [], unknown: [], unclear: [] } : readSpoken(text, c.items, asked);
  // "Three bags" while being asked for cartons: the one item left that's counted in bags.
  const bare = alone.filter((b) => {
    if (!b.unit || /^(?:case|box|pack|each|piece|pc)/.test(b.unit) || (asked && toCountUnits(asked, b.qty, b.unit) != null)) return true;
    const theirs = missing(c).filter((i) => unitName(i, 1) === b.unit.replace(/s$/, "") && !said.some((s) => s.item === i));
    if (theirs.length !== 1) return true;
    said.push({ item: theirs[0], ...b, keep: false });
    return false;
  });

  if (!said.length && !bare.length && !unclear.length && !unknown.length) {
    // Asked again, until they say which or never mind.
    const unsized = byKey(c, call.size?.key);
    if (unsized && !FINISH.test(t)) return { say: sizeLine(unsized, call.size!.qty), end: false };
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
  const heard: Said[] = [...said];
  if (bare.length === 1 && asked && !said.some((s) => s.item === asked)) heard.unshift({ item: asked, ...bare[0], keep: false });
  else if (bare.length && !heard.length) return call.checking ? { say: "Which item is that for?", end: false } : more("I heard more than one number.");

  const which = askSize(c, call, heard) || sized?.say;
  if (!which && call.size && heard.some((s) => s.item.key === call.size!.key)) call.size = undefined;
  const { all, totals } = addUp(c, call, heard, true);
  const lines: string[] = unclear.map((u) => `Is ${fmtNum(u.qty)} for ${u.items.map(lower).join(" or ")}? Say the name with the number.`);
  let [answered, changed, saved] = [false, false, false];
  const before = { ...c.pending, ...c.counts };
  for (const r of applyCounts(c, all, tooMany(c))) {
    if (r.is === "saved") {
      noted(call, r.item.key, before[r.item.key], r.qty, raw);
      keepPacks(call, r.item, r.qty, heard);
      call.last = r.item.key;
      saved = true;
      changed ||= !!r.changed;
      answered ||= r.item === asked;
    } else if (r.is === "unit" && r.item !== asked) {
      call.asking = r.item.key;
      return { say: question(r.item), end: false };
    }
  }
  // Moving on to the next item says it was heard. A word is needed only for a change, or when the same question comes again.
  if (totals.size) lines.unshift(...c.items.filter((i) => totals.has(i.key)).map((i) => inAll(c, i)));
  else if (changed) lines.unshift("Changed it.");
  else if (saved && !answered) lines.unshift("Got it.");
  if (which) return { say: [...lines, which].join(" "), end: false };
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

/** A number set by hand on the screen, or `na`: not here today. `to`: it was for another item, so this one has to be counted again. Null: not a number KoreFi can use. */
export function fixCount(c: StockCount, key: string, qty: number, to = key, na = false, packs?: Packs): { say: string } | null {
  const [from, item] = [byKey(c, key), byKey(c, to)];
  if (!c.call || !from || !item) return null;
  c.call.empty = undefined;
  if (na) {
    notToday(c, from);
    return fixed(c);
  }
  if (!Number.isFinite(qty) || qty < 0 || qty > 100_000) return null;
  const n = Math.round(qty * 100) / 100;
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
  delete c.na?.[to];
  if (packsAre(item, n, packs)) (c.call.packs ??= {})[to] = packs!;
  if (c.call.size && (c.call.size.key === to || c.call.size.key === key)) c.call.size = undefined;
  if (c.call.places) c.call.places[to] = { [homeOf(item)]: n };
  if (c.call.again?.key === to || c.call.again?.key === key) c.call.again = undefined;
  const then = fixed(c);
  // The last thing said was its old weight.
  return item.sizes && !then.say && !c.call.endedAt ? { say: inAll(c, item) } : then;
}
/** What's next after a change by hand. */
function fixed(c: StockCount): { say: string } {
  if (!c.call) return { say: "" };
  // After the call: it's done again, or open for the item that lost its number.
  if (c.call.endedAt) {
    c.state = allCounted(c) ? "counted" : "asked";
    return { say: "" };
  }
  if (c.call.listing) return { say: missing(c).length ? "" : listDone(c, c.call, new Date()).say };
  return { say: `Changed it. ${next(c, c.call)}` };
}

function finish(c: StockCount, now: Date) {
  endCall(c, now);
  const left = [...missing(c), ...c.items.filter((i) => i.key in c.pending)];
  return { say: left.length ? `OK, I've saved what you counted. Send me ${few(left, "the rest")} when you can. Bye.` : `Thanks, ${firstName(c)}. Bye.`, end: true };
}

// ───────── After the call ─────────

const lasted = (c: StockCount) => {
  const s = Math.max(0, Math.round(((c.call?.endedAt ?? c.call?.lastAt ?? 0) - (c.call?.startedAt ?? 0)) / 1000));
  return s < 60 ? `${s} seconds` : `${Math.round(s / 60)} ${Math.round(s / 60) === 1 ? "minute" : "minutes"}`;
};

/** The summaries as plain text: `staff` lists what was counted, to fix a mistake. `manager` is one line, above the order to approve. */
export function callSummary(c: StockCount): { staff: string; manager: string } {
  const n = Object.keys(c.counts).length;
  const na = c.items.filter((i) => i.key in (c.na ?? {}));
  const left = c.items.filter((i) => !(i.key in c.counts) && !na.includes(i));
  const low = lowNow(c);
  const extra = [na.length && `Not today: ${names(na.map((i) => i.name))}.`, low.length && `Low: ${low.join(", ")}.`, c.notes?.length && `Notes: ${c.notes.join("; ")}.`].filter(Boolean) as string[];
  const big = c.items.filter((i) => i.key in (c.prev ?? {}) && i.key in c.counts && Math.abs(c.counts[i.key] - c.prev![i.key]) >= 3 && (c.counts[i.key] > c.prev![i.key] * 2 || c.counts[i.key] < c.prev![i.key] / 2));
  const checks = [c.odd && `${c.odd} odd ${c.odd === 1 ? "number" : "numbers"} checked`, c.fixed && `${c.fixed} ${c.fixed === 1 ? "correction" : "corrections"}`].filter(Boolean).join(", ");
  return {
    staff: [`${left.length ? "🧺" : "✅"} ${n} of ${c.items.length} counted for ${c.outlet}`, ...c.items.filter((i) => i.key in c.counts).map((i) => `• ${i.name} ${amountText(i, c.counts[i.key])}`), ...(left.length ? [`Not counted: ${names(left.map((i) => i.name))}`] : []), ...extra, "Wrong one? Just say or type it again."].join("\n"),
    manager: `📞 ${firstName(c)} counted ${left.length ? `${n} of ${c.items.length}` : `all ${n}`} items by call in ${lasted(c)}.${checks ? ` ${checks}.` : ""}${big.length ? ` Big changes since the last count: ${big.map((i) => `${lower(i)} ${shortAmount(i, c.prev![i.key])} to ${shortAmount(i, c.counts[i.key])}`).join(", ")}.` : ""}${extra.map((x) => ` ${x}`).join("")}`,
  };
}
