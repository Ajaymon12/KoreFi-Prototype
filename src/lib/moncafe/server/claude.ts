// Claude, for staff questions in the chat when someone picked it. Server only. Called over HTTP like the other services
// here. Null means "couldn't": the free model answers instead.
import { addCost, apiFetch } from "./apiCalls";
import type { ChatModelId } from "../models";
import { claudeKey, dailyLimit } from "./paid";
import { tokenCost } from "./prices";

const MODELS = { haiku: "claude-haiku-5-5", opus: "claude-opus-5-6" } as const;
const allowed = dailyLimit(200); // questions

export async function askClaude(which: Exclude<ChatModelId, "free">, prompt: string, instructions: string): Promise<string | null> {
  const key = claudeKey();
  if (!key) return null;
  if (!allowed(1)) return console.warn("[claude] the daily limit is reached: using the free model"), null;
  const op = which === "opus" ? "Staff question (Opus)" : "Staff question (Haiku)";
  try {
    const res = await apiFetch({ service: "claude", op }, "https://api.anthropic.com/v1/messages", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      // Room for its thinking as well as the answer. Looking something up in the guide needs little of it.
      body: JSON.stringify({ model: MODELS[which], max_tokens: 4000, output_config: { effort: "low" }, system: instructions, messages: [{ role: "user", content: prompt }] }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`Claude ${res.status}`);
    const r = (await res.json()) as { stop_reason?: string; content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
    console.info(`[paid] ${MODELS[which]}: ${r.usage?.input_tokens ?? "?"} tokens in, ${r.usage?.output_tokens ?? "?"} out`);
    addCost("claude", op, tokenCost(MODELS[which], r.usage?.input_tokens, r.usage?.output_tokens));
    const text = (r.content ?? []).map((b) => (b.type === "text" ? (b.text ?? "") : "")).join("").trim();
    // Declined, cut off or empty.
    if (r.stop_reason !== "end_turn" || !text) throw new Error(`Claude stopped: ${r.stop_reason}`);
    return text;
  } catch (e) {
    console.warn("[claude] using the free model:", e instanceof Error ? e.message : "Claude failed");
    return null;
  }
}
