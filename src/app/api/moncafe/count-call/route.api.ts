import { randomUUID } from "node:crypto";
import { sizeText, stockItemsOf, unitName } from "@/lib/moncafe/inventory";
import { hearingId } from "@/lib/moncafe/models";
import { allCounted, callSummary, countCallTurn, endCall, fixCount, listFromNow, startCall } from "@/lib/moncafe/server/countCall";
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

// Practice counts only, so far: the demo's stock list, and the count itself lives on the phone (sealed), because the
// hosted site keeps nothing between requests. Nobody is messaged and nothing is saved. Real counts come with the logins.
const newCount = (person: string, outlet: string): StockCount => ({ id: randomUUID(), outlet: outlet || "Hyde Park", date: localDay(new Date()), person: person || "Nora Kim", chat: "", state: "asked", items: stockItemsOf(STARTER), counts: {}, pending: {}, heard: 0, voice: 0, odd: 0, fixed: 0 });

/**
 * One turn of a stock count by talking (server/countCall). A form: `do` = start | say | fix | end, `state` (from the last
 * reply), `chat` when it's a message and not a call, for start `person` and `outlet`, for say either `text` or `audio` (heard here, when live hearing isn't used, by `model`), and for fix `key`, `qty`, `to`.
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
    listFromNow(c);
    let heard = "";
    let answer = "";
    if (what === "start") answer = startCall(c, new Date(), true);
    else if (what === "end") endCall(c, new Date());
    else if (what === "fix") {
      const r = fixCount(c, field("key"), Number(field("qty") || NaN), field("to") || undefined);
      if (!r) return Response.json({ error: "That isn't a number KoreFi can use." }, { status: 400 });
      answer = r.say;
    } else {
      const audio = form.get("audio");
      if (audio instanceof Blob) {
        if (audio.size > MAX_AUDIO) return Response.json({ error: "That was too long. Say a few items at a time." }, { status: 413 });
        // No list of items for the transcriber: with one, it heard "No, fifteen" as "whole milk 15". Without, what it
        // mishears ("four old milk") doesn't fit an item, and gets asked about.
        heard = await hearWith(fromOurPage(req) ? hearingId(form.get("model")) : "free", Buffer.from(await audio.arrayBuffer()), (audio.type || "audio/wav").split(";")[0]);
      } else heard = field("text").slice(0, 1000).trim();
      if (c.call) c.call.chat = !!field("chat");
      if (heard) answer = countCallTurn(c, heard, new Date()).say;
    }
    const n = c;
    const end = !!n.call?.endedAt;
    const at = Object.keys(n.counts);
    return Response.json({
      state: seal("count", n, A_DAY),
      heard,
      answer,
      sig: answer && sign("line", answer),
      end,
      checking: !end && !!n.call?.checking,
      listing: !end && !!n.call?.listing,
      rest: !end && !!n.call?.listing && !!n.call.rest,
      asking: (!end && (n.call?.asking ?? n.call?.confirm)) || "",
      loose: !end && !!n.call?.loose,
      done: allCounted(n),
      outlet: n.outlet,
      person: n.person,
      items: n.items.map((i) => ({ key: i.key, name: i.name, unit: unitName(i, 1), units: unitName(i), pack: i.pack, group: i.supplier, count: n.counts[i.key] ?? null, at: at.indexOf(i.key), size: sizeText(i), place: i.place ?? "", odd: n.pending[i.key] ?? null, said: n.call?.said?.[i.key] ?? "", was: n.call?.was?.[i.key] ?? null })),
      summary: end ? callSummary(n) : null,
    } satisfies CountCallReply);
  } catch (e) {
    return fail(e);
  }
}
