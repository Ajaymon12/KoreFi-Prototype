// Claude, for questions in the phone and desktop chats when someone picked it. Server only. Called over HTTP like the
// other services here. askClaude: null means "couldn't": the free model answers instead.
import { AiError, type ChatMessage, type ToolCall, type ToolSpec } from "./ai";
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

// ───────── The desktop chat, which looks things up with tools ─────────

type Block = { type: string; text?: string; id?: string; name?: string; input?: unknown };
type Said = { role: "user" | "assistant"; content: string | unknown[] };
const chatAllowed = dailyLimit(100); // questions, each up to 7 requests

/** Our messages (OpenAI's shape) in Claude's: the system text apart, and one message for all of a round's tool results. */
function forClaude(messages: ChatMessage[]): { system: string; messages: Said[] } {
  const out: Said[] = [];
  let results: unknown[] | null = null;
  for (const m of messages) {
    if (m.role === "system") continue;
    if (m.role === "tool") {
      if (!results) out.push({ role: "user", content: (results = []) });
      results.push({ type: "tool_result", tool_use_id: m.tool_call_id, content: m.content });
      continue;
    }
    results = null;
    // Claude's own turn goes back exactly as it came: its thinking is only valid unchanged.
    if (m.role === "assistant") {
      if (out.length) out.push({ role: "assistant", content: m.claude ?? m.content ?? "" }); // The first message has to be the owner's.
    } else out.push({ role: "user", content: m.content });
  }
  return { system: messages.flatMap((m) => (m.role === "system" ? [m.content] : [])).join("\n\n"), messages: out };
}

/** Same job as ai.ts's chatWithTools. `last`: it has to answer now, without looking anything else up. */
export async function claudeWithTools({ which, messages, tools, first, last }: { which: Exclude<ChatModelId, "free">; messages: ChatMessage[]; tools: ToolSpec[]; first: boolean; last: boolean }): Promise<{ content: string; toolCalls: ToolCall[]; model: string; claude: unknown[] }> {
  const key = claudeKey();
  if (!key) throw new AiError("Claude has no key.");
  if (first && !chatAllowed(1)) throw new AiError("The daily limit is reached.");
  const op = which === "opus" ? "Desktop chat (Opus)" : "Desktop chat (Haiku)";
  const model = MODELS[which];
  const res = await apiFetch({ service: "claude", op }, "https://api.anthropic.com/v1/messages", {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model,
      max_tokens: 8000,
      output_config: { effort: "low" },
      // Each round sends everything before it again: cached, that costs a fraction.
      cache_control: { type: "ephemeral" },
      ...forClaude(messages),
      // The tools stay on the last round too: taking them away would change what its thinking was based on.
      tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })),
      tool_choice: { type: last ? "none" : "auto" },
    }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) throw new AiError(`Claude ${res.status}`); // Not its message: it could repeat the key.
  const r = (await res.json()) as { stop_reason?: string; content?: Block[]; usage?: { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number } };
  const u = r.usage ?? {};
  console.info(`[paid] ${model}: ${u.input_tokens ?? "?"} tokens in, ${u.cache_read_input_tokens ?? 0} from cache, ${u.output_tokens ?? "?"} out`);
  // Writing to the cache costs a quarter more than plain input; reading from it a tenth or less.
  addCost("claude", op, tokenCost(model, (u.input_tokens ?? 0) + 1.25 * (u.cache_creation_input_tokens ?? 0) + 0.1 * (u.cache_read_input_tokens ?? 0), u.output_tokens));
  const content = r.content ?? [];
  if (r.stop_reason !== "end_turn" && r.stop_reason !== "tool_use") throw new AiError(`Claude stopped: ${r.stop_reason}`);
  return {
    content: content.map((b) => (b.type === "text" ? (b.text ?? "") : "")).join("").trim(),
    toolCalls: r.stop_reason === "tool_use" ? content.flatMap((b): ToolCall[] => (b.type === "tool_use" ? [{ id: b.id!, type: "function", function: { name: b.name!, arguments: JSON.stringify(b.input ?? {}) } }] : [])) : [],
    model,
    claude: content,
  };
}
