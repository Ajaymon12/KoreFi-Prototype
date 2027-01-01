// KoreFi's recorded lines for the stock count (lib/moncafe/countVoices): loading a voice, and playing sentences from it.
import { asset } from "@/lib/asset";
import type { VoiceId } from "@/lib/moncafe/countVoices";

/** `where`: each sentence's start and length in `sound`, in seconds. */
export type Bank = { sound: AudioBuffer; where: Record<string, [number, number]> };

export async function loadBank(ctx: AudioContext, id: VoiceId): Promise<Bank> {
  const get = async (kind: string) => {
    const res = await fetch(asset(`/phone/voices/${id}.${kind}`));
    if (!res.ok) throw new Error(`No ${kind} for the voice ${id}.`);
    return res;
  };
  const [sound, where] = await Promise.all([get("mp3").then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)), get("json").then((r) => r.json())]);
  return { sound, where };
}

/** Plays the sentences one after another. Returns the sounds (stop them to cut in) and how many seconds it takes. */
export function playLines(ctx: AudioContext, bank: Bank, lines: string[]): { sounds: AudioBufferSourceNode[]; seconds: number } {
  let at = ctx.currentTime + 0.03;
  const sounds = lines.map((l) => {
    const [start, length] = bank.where[l];
    const s = ctx.createBufferSource();
    s.buffer = bank.sound;
    s.connect(ctx.destination);
    s.start(at, start, length);
    // A short breath between sentences.
    at += length + 0.12;
    return s;
  });
  return { sounds, seconds: at - ctx.currentTime };
}
