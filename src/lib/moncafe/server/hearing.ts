// Speech to text, free or paid. Server only: the phone sends the sound here and gets words back, so it never sees a key.
// The paid one is used only when the phone asked for it (voice notes on OpenAI Live are transcribed too: it only does calls). If it can't be, the free one hears instead, never the other way round.
import type { HearingId } from "../models";
import { addCost, apiFetch } from "./apiCalls";
import { transcribe } from "./ai";
import { dailyLimit, openaiKey } from "./paid";
import { transcribeCost } from "./prices";

const MODEL = "gpt-transcribe"; // $0.0045 a minute, December 2026.
const allowed = dailyLimit(60); // minutes
const MOST_BYTES = 4_000_000;
const NOTE_MINUTES = 2; // The longest voice note the app records.

const FILES: Record<string, string> = { "audio/wav": "wav", "audio/webm": "webm", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/ogg": "ogg", "audio/mpeg": "mp3" };

/** A call's clips are plain 16-bit sound at 16,000 samples a second; a voice note counts as the longest it can be. */
const minutesOf = (audio: Buffer, ext: string) => (ext === "wav" ? audio.length / 32_000 / 60 : NOTE_MINUTES);

async function openai(audio: Buffer, mimeType: string, ext: string): Promise<string> {
  const form = new FormData();
  form.set("model", MODEL);
  form.set("file", new Blob([new Uint8Array(audio)], { type: mimeType }), `speech.${ext}`);
  const res = await apiFetch({ service: "openai", op: "Transcribe speech", readError: false }, "https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    cache: "no-store",
    headers: { Authorization: `Bearer ${openaiKey()}` },
    body: form,
    signal: AbortSignal.timeout(12_000),
  });
  // Only the number: OpenAI's own message can repeat part of the key.
  if (!res.ok) throw new Error(`OpenAI ${res.status}`);
  console.info(`[paid] ${MODEL}: one clip`);
  addCost("openai", "Transcribe speech", transcribeCost(minutesOf(audio, ext)));
  const { text } = (await res.json()) as { text?: unknown };
  if (typeof text !== "string") throw new Error("OpenAI sent no words back");
  return text.trim();
}

export async function hearWith(model: HearingId, audio: Buffer, mimeType: string): Promise<string> {
  const ext = FILES[mimeType];
  if (model !== "free" && openaiKey() && ext && audio.length <= MOST_BYTES) {
    if (!allowed(minutesOf(audio, ext))) console.warn("[hearing] OpenAI's daily limit is reached: using the free one");
    else
      try {
        return await openai(audio, mimeType, ext);
      } catch (e) {
        console.warn("[hearing] using the free one:", e instanceof Error ? e.message : "OpenAI failed");
      }
  }
  return transcribe(audio, mimeType);
}
