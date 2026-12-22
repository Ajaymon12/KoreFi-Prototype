// A call on OpenAI's gpt-live-1.2. The phone's sound goes straight to OpenAI over WebRTC, but only our server can start
// the call, so the key and the instructions stay here. The model is KoreFi's ears and voice: what was said comes back to
// count-call as words, and our code decides the numbers and the reply. Server only.
import { addCost, apiFetch } from "./apiCalls";
import { dailyLimit, openaiKey } from "./paid";
import { liveCallCost } from "./prices";

/** $0.05 a minute, and the phone hangs up after ten minutes: about $6 a day at the very most, for each copy of the server. */
const allowed = dailyLimit(12);

const instructions = (words: string[]) => `You are the voice of KoreFi, on a phone call with someone who works at a restaurant.
Another system does the thinking. It listens to the call and gives you KoreFi's replies as commentary.

When you are given commentary, say it once, in the same words, warmly and briefly. Add nothing.
The rest of the time stay completely silent. Do not greet, confirm, repeat numbers back, encourage, answer questions, fill pauses or ask anything yourself. People walk around and count while they are on the call, so silence is normal and is never a reason to speak.
Do not make listening sounds such as "mm-hm". If they talk while you are speaking, stop.
Never state a count, a rule or a fact that was not in the commentary.
Do not delegate and do not say you are checking something.

Words you may hear: ${words.join(", ")}.`;

const START = "Start a live call";
/** The phone hangs up after ten minutes. */
const LONGEST = 10 * 60;

/** A call ended. The sound never passes through here, so only the phone knows how long it was. For the cost estimate. */
export function liveCallEnded(seconds: number) {
  if (openaiKey() && Number.isFinite(seconds)) addCost("openai", START, liveCallCost(Math.min(Math.max(seconds, 0), LONGEST)));
}

/** The phone's offer in, OpenAI's answer out. Null: use the free voice instead. */
export async function startLiveCall(sdp: string, words: string[]): Promise<string | null> {
  const key = openaiKey();
  // Sound only: video costs more.
  if (!key || !sdp.startsWith("v=0") || sdp.length > 30_000 || /^m=video/m.test(sdp)) return null;
  if (!allowed(1)) return console.warn("[live call] the daily limit is reached: using the free voice"), null;
  try {
    const res = await apiFetch({ service: "openai", op: START, readError: false }, "https://api.openai.com/v1/live/sessions", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        session: { model: "gpt-live-1.2", instructions: instructions(words), speech_eagerness: "low", store: false, audio: { output: { voice: "marin" } }, delegation: { type: "client" } },
        transport: { type: "webrtc", sdp },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    // Only the number: OpenAI's own message can repeat part of the key.
    if (!res.ok) throw new Error(`OpenAI ${res.status}`);
    console.info("[paid] gpt-live-1.2: a call started");
    const answer = ((await res.json()) as { transport?: { sdp?: unknown } }).transport?.sdp;
    if (typeof answer !== "string") throw new Error("OpenAI sent no answer back");
    return answer;
  } catch (e) {
    console.warn("[live call] using the free voice:", e instanceof Error ? e.message : "OpenAI failed");
    return null;
  }
}
