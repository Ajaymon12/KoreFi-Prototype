import { randomUUID } from "node:crypto";
import { packsFor, sizeText, unitName, type Packs, type StockItem } from "@/lib/moncafe/inventory";
import { langId } from "@/lib/moncafe/languages";
import { chatModelId, hearingId } from "@/lib/moncafe/models";
import { COUNT_ITEMS } from "@/lib/moncafe/stockList";
import { allCounted, callSummary, countCallTurn, endCall, fixCount, listFromNow, packsAre, startCall, toTodaysList, voiceSaid, numberFor } from "@/lib/moncafe/server/countCall";
import { answerFromCount, askAboutCount } from "@/lib/moncafe/server/countQuestions";
import { hearWith } from "@/lib/moncafe/server/hearing";
import { fail } from "@/lib/moncafe/server/http";
import type { StockCount } from "@/lib/moncafe/server/inventory";
import { STARTER } from "@/lib/moncafe/server/knowledge";
import { localDay } from "@/lib/moncafe/server/phrases";
import { fromOurPage } from "@/lib/moncafe/server/paid";
import { practiceGuard } from "@/lib/moncafe/server/practice";
import { seal, sign, unseal } from "@/lib/moncafe/server/seal";
import type { CountCallReply } from "@/lib/moncafe/countCall";

export const dynamic = "force-dynamic";

const MAX_AUDIO = 4_000_000;
const A_DAY = 24 * 60 * 60_000;

// Practice counts only, so far: the kitchen's daily sheet, and the count itself lives on the phone (sealed), because the
// hosted site keeps nothing between requests. Nobody is messaged and nothing is saved. Real counts come with the logins.
const newCount = (person: string, outlet: string): StockCount => ({ id: randomUUID(), outlet: outlet || "Hyde Park", date: localDay(new Date()), person: person || "Nora Kim", chat: "", state: "asked", items: COUNT_ITEMS, counts: {}, pending: {}, heard: 0, voice: 0, odd: 0, fixed: 0 });

/** The numbers of the last finished count, kept on the phone: only items on the list, and only numbers. */
function lastCounts(text: string): Record<string, number> | undefined {
  try {
    const all = JSON.parse(text) as Record<string, unknown>;
    const good = COUNT_ITEMS.flatMap((i) => (typeof all[i.key] === "number" && (all[i.key] as number) >= 0 && (all[i.key] as number) < 100_000 ? [[i.key, all[i.key] as number]] : []));
    return good.length ? Object.fromEntries(good) : undefined;
  } catch {
    return undefined;
  }
}

/** "1000:2,300:5". */
function packsIn(text: string): Packs | undefined {
  const all = text.split(",").flatMap((p) => (/^\d{1,5}:\d{1,4}(?:\.\d{1,2})?$/.test(p) && Number(p.split(":")[1]) ? [p.split(":")] : []));
  return all.length ? Object.fromEntries(all.map(([size, n]) => [size, Number(n)])) : undefined;
}
/** For an item that comes in more than one pack size: what its count is made of. */
function packsOf(c: StockCount, i: StockItem) {
  if (!i.sizes) return {};
  const n = c.counts[i.key] ?? c.pending[i.key] ?? 0;
  const said = c.call?.packs?.[i.key];
  return { packs: { sizes: i.sizes, per: i.per, now: packsAre(i, n, said) ? said! : packsFor(i.sizes, Math.round(n * i.per)) } };
}

/**
 * One turn of a stock count by talking (server/countCall). A form: `do` = start | say | ask | voice | fix | end, `state` (from the last
 * reply), `chat` when it's a message and not a call, for start `person`, `outlet`, `lang` and `prev` (the last count), for say either `text` or `audio` (heard here, when live hearing isn't used, by `model`), and for fix `key`, `qty`, `to`, or `na` for not today, and `packs` for which sizes.
 * `own`: the live voice answers questions itself. When it can't, `ask` with the `text` gets it an answer. `voice`: what the live voice said itself, as `text`, to check against the count. `chatModel`: who answers what the count can't.
 */
export async function POST(req: Request) {
  const blocked = await practiceGuard(req);
  if (blocked) return blocked;
  try {
    const form = await req.formData();
    const field = (k: string) => String(form.get(k) ?? "");
    /** Who is counting and where, for the greeting. */
    const name = (k: string) => field(k).replace(/[^\p{L}\p{N}\p{M} .'’&-]/gu, "").trim().slice(0, 60);
    const what = field("do");
    let c = unseal<StockCount>("count", field("state"));
    if (!c) {
      if (what !== "start") return Response.json({ error: "That count has ended. Start a new one.", over: true }, { status: 404 });
      c = newCount(name("person"), name("outlet"));
    }
    if (what === "start" && !c.prev) c.prev = lastCounts(field("prev"));
    listFromNow(c);
    toTodaysList(c, COUNT_ITEMS);
    let heard = "";
    let answer = "";
    if (what === "start") {
      answer = startCall(c, new Date(), true);
      if (field("lang")) c.call!.lang = langId(field("lang"));
    }
    else if (what === "end") endCall(c, new Date());
    else if (what === "fix") {
      const r = fixCount(c, field("key"), Number(field("qty") || NaN), field("to") || undefined, !!field("na"), packsIn(field("packs")));
      if (!r) return Response.json({ error: "That isn't a number KoreFi can use." }, { status: 400 });
      answer = r.say;
    } else if (what === "voice") {
      answer = voiceSaid(c, field("text").slice(0, 1000).trim(), new Date()).say;
    } else if (what === "ask") {
      const asked = field("text").slice(0, 500).trim();
      answer = asked && (answerFromCount(c, asked)?.say ?? (await askAboutCount(c, asked, STARTER, "free", c.call?.lang)));
    } else {
      const audio = form.get("audio");
      if (audio instanceof Blob) {
        if (audio.size > MAX_AUDIO) return Response.json({ error: "That was too long. Say a few items at a time." }, { status: 413 });
        // No list of items for the transcriber: with one, it heard "No, fifteen" as "whole milk 15". Without, what it
        // mishears ("four old milk") doesn't fit an item, and gets asked about.
        heard = await hearWith(fromOurPage(req) ? hearingId(form.get("model")) : "free", Buffer.from(await audio.arrayBuffer()), (audio.type || "audio/wav").split(";")[0]);
      } else heard = field("text").slice(0, 1000).trim();
      if (c.call) c.call.chat = !!field("chat");
      if (heard) {
        const r = countCallTurn(c, heard, new Date(), !!field("own"));
        answer = r.ask ? [r.say, await askAboutCount(c, r.ask, STARTER, fromOurPage(req) ? chatModelId(form.get("chatModel")) : "free", c.call?.lang)].filter(Boolean).join(" ") : r.say;
      }
    }
    const n = c;
    const end = !!n.call?.endedAt;
    const ask = answer || !heard ? "" : numberFor(n);
    const at = Object.keys(n.counts);
    return Response.json({
      state: seal("count", n, A_DAY),
      heard,
      answer,
      sig: answer && sign("line", answer),
      ask: ask ? { say: ask, sig: sign("line", ask) } : null,
      end,
      checking: !end && !!n.call?.checking,
      listing: !end && !!n.call?.listing,
      rest: !end && !!n.call?.listing && !!n.call.rest,
      asking: (!end && (n.call?.size?.key ?? n.call?.again?.key ?? n.call?.asking ?? n.call?.confirm)) || "",
      empty: !end && !!n.call?.empty,
      again: (!end && n.call?.again?.qty) || null,
      whichSize: (!end && n.call?.size?.qty) || null,
      lang: n.call?.lang ?? "en",
      loose: !end && !!n.call?.loose,
      done: allCounted(n),
      outlet: n.outlet,
      person: n.person,
      items: n.items.map((i) => ({ key: i.key, name: i.name, unit: unitName(i, 1), units: unitName(i), pack: i.pack, group: i.supplier, count: n.counts[i.key] ?? null, at: at.indexOf(i.key), size: sizeText(i), place: i.place ?? "", odd: n.pending[i.key] ?? null, na: i.key in (n.na ?? {}), low: i.low ?? null, said: n.call?.said?.[i.key] ?? "", was: n.call?.was?.[i.key] ?? null, ...packsOf(n, i) })),
      notes: n.notes ?? [],
      summary: end ? callSummary(n) : null,
    } satisfies CountCallReply);
  } catch (e) {
    return fail(e);
  }
}
