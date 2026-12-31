// The models the owner can pick in the chat (the picker beside Send). Server only: the browser gets this list from
// /api/moncafe/status, and a model it sends back is used only if it's on it.

import { AiError, aiModel, isGemini } from "./ai";
import type { ChatModel } from "../pieces";

/** Each one must call tools, and have quota on the key in use. The Pro models have none on Gemini's free tier. */
const GEMINI: ChatModel[] = [
  { id: "gemini-3.5-flash-lite", name: "3.5 Flash-Lite", note: "Fastest. Good for everyday questions" },
  { id: "gemini-3.5-flash", name: "3.5 Flash", note: "Thinks longer. Can be slow at busy times" },
  { id: "gemini-3.1-flash-lite", name: "3.1 Flash-Lite", note: "Older and fast. Use it if the others are busy" },
];

/** The default (AI_MODEL) comes first. Empty when there's nothing to choose between. */
export function chatModels(): ChatModel[] {
  if (!isGemini()) return [];
  const main = aiModel();
  return [GEMINI.find((m) => m.id === main) ?? { id: main, name: main.replace(/^gemini-/, ""), note: "The usual model" }, ...GEMINI.filter((m) => m.id !== main)];
}

/** The model to use for a chat message: undefined means the default, also when the browser sent one that isn't offered. */
export const pickedModel = (id: unknown): string | undefined => chatModels().slice(1).find((m) => m.id === id)?.id;

/** How long a picked model gets for each answer before the owner is told to switch. */
export const PICKED_TIMEOUT = 45_000;

/** Runs a chat answer. If the picked model is what failed, says so and names the one to go back to. */
export async function withPicked<T>(model: string | undefined, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    const timedOut = e instanceof Error && e.name === "TimeoutError";
    if (!model || !(timedOut || e instanceof AiError)) throw e;
    const [main, ...rest] = chatModels();
    const name = rest.find((m) => m.id === model)?.name ?? model;
    throw new AiError(`${name} ${timedOut ? "took too long" : "isn't available right now"}. Switch to ${main.name} beside the Send button, or try again in a minute.`);
  }
}
