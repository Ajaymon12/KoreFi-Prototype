// The desktop chat's models (the picker beside Send): the same choices, names and prices as the phone app's
// (lib/moncafe/models). Server only: the browser gets the list from /api/moncafe/status.

import { AiError, aiConfigured } from "./ai";
import { claudeKey, fromOurPage } from "./paid";
import { CHAT_MODELS, chatModelId, type ChatModelId } from "../models";
import type { ChatModel } from "../pieces";

export type PaidModel = Exclude<ChatModelId, "free">;

/** The free one comes first and is the default. `off`: why it can't be picked. */
export function chatModels(): ChatModel[] {
  if (!aiConfigured()) return [];
  return CHAT_MODELS.map((m) => ({ id: m.id, name: m.name, price: m.price, note: m.id === "free" ? "Good for everyday questions" : m.detail, ...(m.needs === "claude" && !claudeKey() && { off: "Not set up yet" }) }));
}

/** The paid model to answer with. Undefined is the free one: nothing paid was picked, there's no key, or another site is asking. */
export function pickedModel(req: Request, id: unknown): PaidModel | undefined {
  const m = chatModelId(id);
  return m !== "free" && claudeKey() && fromOurPage(req) ? m : undefined;
}

/**
 * Runs a chat answer. If the picked model fails, says so and names the one to go back to. It isn't answered again by
 * the free one: the first try may already have made a workflow, and a second would make another.
 */
export async function withPicked<T>(model: PaidModel | undefined, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    const timedOut = e instanceof Error && e.name === "TimeoutError";
    if (!model || !(timedOut || e instanceof AiError)) throw e;
    const name = (id: ChatModelId) => CHAT_MODELS.find((m) => m.id === id)!.name;
    console.warn(`[claude] chat: ${timedOut ? "timed out" : e.message}`);
    throw new AiError(`${name(model)} ${timedOut ? "took too long" : "isn't available right now"}. Switch to ${name("free")} beside the Send button, or try again in a minute.`);
  }
}
