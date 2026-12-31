// The AI step: any OpenAI-compatible chat endpoint. Server only.
//  - Gemini (free key from Google AI Studio): AI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
//  - OpenCode Zen: AI_BASE_URL=https://opencode.ai/zen/v1
// AI_* wins; the older OPENCODE_* names still work.

import { addCost, apiFetch } from "./apiCalls";
import { readAloudCost, tokenCost } from "./prices";

const env = (k: string) => process.env[`AI_${k}`] || process.env[`OPENCODE_${k}`] || "";
export const aiConfigured = () => !!env("API_KEY");
const base = () => (env("BASE_URL") || "https://opencode.ai/zen/v1").replace(/\/+$/, "");
export const aiModel = () => env("MODEL") || "big-pickle";
const provider = () => (base().includes("googleapis.com") ? "Gemini" : base().includes("opencode.ai") ? "OpenCode" : "AI");

/** For the API monitor. */
export const aiName = () => (provider() === "AI" ? "AI model" : provider());

/** What an answer used, in either of Gemini's shapes. Everything past the prompt is billed as output, its thinking too. */
type Used = { usage?: { prompt_tokens?: number; total_tokens?: number }; usageMetadata?: { promptTokenCount?: number; totalTokenCount?: number } };
function charge(op: string, model: string, r: Used) {
  const sent = r.usage?.prompt_tokens ?? r.usageMetadata?.promptTokenCount ?? 0;
  const all = r.usage?.total_tokens ?? r.usageMetadata?.totalTokenCount ?? sent;
  addCost("ai", op, tokenCost(model, sent, Math.max(0, all - sent)));
}

export const isGemini = () => aiConfigured() && provider() === "Gemini";

export class AiError extends Error {}

export async function ask({ prompt, instructions, model, timeoutMs }: { prompt: string; instructions?: string; model?: string; timeoutMs?: number }): Promise<{ text: string; model: string }> {
  if (!aiConfigured()) throw new AiError("The AI step needs AI_API_KEY (and AI_BASE_URL, AI_MODEL) in .env.local.");
  const m = model || aiModel();
  const res = await apiFetch({ service: "ai", op: "Answer a prompt" }, `${base()}/chat/completions`, {
    method: "POST",
    signal: timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined,
    cache: "no-store",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${env("API_KEY")}` },
    body: JSON.stringify({
      model: m,
      messages: [...(instructions ? [{ role: "system", content: instructions }] : []), { role: "user", content: prompt }],
    }),
  });
  const body = await res.text();
  if (!res.ok) {
    const hint =
      res.status === 401 || res.status === 403
        ? ` Check AI_API_KEY${provider() === "OpenCode" ? `, or the model "${m}" may not allow direct calls on the free tier` : ""}.`
        : res.status === 404
          ? ` The model "${m}" wasn't found; check AI_MODEL.`
          : res.status === 429
            ? " Free-tier rate limit hit; wait a minute and run again."
            : "";
    throw new AiError(`${provider()} ${res.status}.${hint} ${body.slice(0, 200)}`.trim());
  }
  const data = JSON.parse(body) as Used & { choices?: { message?: { content?: string } }[] };
  charge("Answer a prompt", m, data);
  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) throw new AiError(`${provider()} returned an empty answer.`);
  return { text, model: m };
}

// ───────── Tool calling (OpenAI-compatible `tools` / `tool_calls`) ─────────

export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };
export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
export type ToolSpec = { name: string; description: string; parameters: Record<string, unknown> };

/** One round: the model answers or asks for tools. The caller runs the tools and calls again (server/agent.ts). */
export async function chatWithTools({ messages, tools, model, timeoutMs }: { messages: ChatMessage[]; tools: ToolSpec[]; model?: string; timeoutMs?: number }): Promise<{ content: string; toolCalls: ToolCall[]; model: string }> {
  if (!aiConfigured()) throw new AiError("The AI agent needs AI_API_KEY (and AI_BASE_URL, AI_MODEL) in .env.local.");
  const m = model || aiModel();
  const res = await apiFetch({ service: "ai", op: "Agent chat" }, `${base()}/chat/completions`, {
    method: "POST",
    signal: timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined,
    cache: "no-store",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${env("API_KEY")}` },
    body: JSON.stringify({ model: m, messages, ...(tools.length ? { tools: tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } })), tool_choice: "auto" } : {}) }),
  });
  const body = await res.text();
  if (!res.ok) throw new AiError(`${provider()} ${res.status}.${res.status === 429 ? " Rate limit hit; wait a minute and run again." : ""} ${body.slice(0, 200)}`.trim());
  const data = JSON.parse(body) as Used & { choices?: { message?: { content?: string | null; tool_calls?: ToolCall[] } }[] };
  charge("Agent chat", m, data);
  const msg = data.choices?.[0]?.message;
  // Some providers leave out the call id or type; the next round needs both. Anything else on the call is kept as it
  // came: Gemini's thinking models add a thought signature (extra_content) that must be sent back with the call.
  const toolCalls = (msg?.tool_calls ?? []).map((c, i) => ({ ...c, id: c.id || `call_${i}`, type: "function" as const, function: { ...c.function, arguments: c.function.arguments || "{}" } }));
  return { content: (msg?.content ?? "").trim(), toolCalls, model: m };
}

/**
 * Speech to text with Gemini's native API (it takes Telegram's OGG/Opus voice notes as they are). Needs a Gemini key:
 * the OpenAI-compatible endpoint other providers offer doesn't take audio the same way.
 */
/** Gemini reads a file (a photo, a PDF) with `prompt`. Text out. */
export async function askWithFile({ prompt, instructions, bytes, mimeType }: { prompt: string; instructions?: string; bytes: Buffer; mimeType: string }): Promise<string> {
  if (!aiConfigured()) throw new AiError("Reading photos and PDFs needs AI_API_KEY (a Gemini key) in .env.local.");
  if (provider() !== "Gemini") throw new AiError("Reading photos and PDFs needs Gemini: set AI_BASE_URL to Gemini's and use a Gemini key.");
  const res = await apiFetch({ service: "ai", op: "Read a photo or PDF" }, `https://generativelanguage.googleapis.com/v1beta/models/${aiModel()}:generateContent`, {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json", "x-goog-api-key": env("API_KEY") },
    body: JSON.stringify({
      ...(instructions ? { system_instruction: { parts: [{ text: instructions }] } } : {}),
      contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: mimeType, data: bytes.toString("base64") } }] }],
    }),
  });
  const body = await res.text();
  if (!res.ok) throw new AiError(`Gemini ${res.status} while reading the file. ${body.slice(0, 200)}`);
  const data = JSON.parse(body) as Used & { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  charge("Read a photo or PDF", aiModel(), data);
  return (data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "").trim();
}

export async function transcribe(audio: Buffer, mimeType: string): Promise<string> {
  if (!aiConfigured()) throw new AiError("Voice needs AI_API_KEY (a Gemini key) in .env.local.");
  if (provider() !== "Gemini") throw new AiError("Voice messages need Gemini: set AI_BASE_URL to Gemini's and use a Gemini key.");
  const res = await apiFetch({ service: "ai", op: "Transcribe voice" }, `https://generativelanguage.googleapis.com/v1beta/models/${aiModel()}:generateContent`, {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json", "x-goog-api-key": env("API_KEY") },
    body: JSON.stringify({
      contents: [{ parts: [{ text: "Transcribe this voice message word for word, in its own language. Reply with only the transcript. If there is no speech, reply with an empty string." }, { inline_data: { mime_type: mimeType, data: audio.toString("base64") } }] }],
    }),
  });
  const body = await res.text();
  if (!res.ok) throw new AiError(`Gemini ${res.status} while transcribing. ${body.slice(0, 200)}`);
  const data = JSON.parse(body) as Used & { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  charge("Transcribe voice", aiModel(), data);
  return (data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "").trim();
}

// ───────── Live voice (Gemini hears, Deepgram speaks) ─────────

const GOOGLE = "generativelanguage.googleapis.com/v1beta";
const HEARING = "models/gemini-transcribe-live-1";
const VOICE = "aura-2-helena-en";
const needGemini = () => {
  if (!aiConfigured() || provider() !== "Gemini") throw new AiError("Live voice needs Gemini: set AI_BASE_URL to Gemini's and use a Gemini key.");
};

/**
 * Lets one phone stream its microphone straight to Google for a while, without ever seeing our key: a token that opens one
 * connection, for hearing only. `words`: names to listen out for. The phone sends `setup` first.
 */
export async function liveHearing(words: string[]): Promise<{ url: string; setup: object }> {
  needGemini();
  const setup = { model: HEARING, generationConfig: { responseModalities: ["TEXT"] }, inputAudioTranscription: { customVocabulary: words } };
  const inMs = (ms: number) => new Date(Date.now() + ms).toISOString();
  const res = await apiFetch({ service: "ai", op: "Start live hearing" }, `https://${GOOGLE}/auth_tokens`, {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json", "x-goog-api-key": env("API_KEY") },
    body: JSON.stringify({ uses: 1, newSessionExpireTime: inMs(60_000), expireTime: inMs(15 * 60_000), bidiGenerateContentSetup: setup }),
  });
  const body = await res.text();
  if (!res.ok) throw new AiError(`Gemini ${res.status} while starting live hearing. ${body.slice(0, 200)}`);
  const { name } = JSON.parse(body) as { name: string };
  return { url: `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(name)}`, setup };
}

/**
 * `text` read aloud, as it's made: 16-bit mono sound at 24,000 samples a second. Deepgram, because Gemini's free plan
 * reads only ten lines a day.
 */
export async function readAloud(text: string, signal?: AbortSignal): Promise<ReadableStream<Uint8Array>> {
  const key = process.env.DEEPGRAM_API_KEY;
  if (!key) throw new AiError("KoreFi's voice needs DEEPGRAM_API_KEY in .env.local.");
  const res = await apiFetch({ service: "deepgram", op: "Read a line aloud" }, `https://api.deepgram.com/v1/speak?model=${VOICE}&encoding=linear16&sample_rate=24000&container=none`, {
    method: "POST",
    cache: "no-store",
    signal,
    headers: { "Content-Type": "application/json", Authorization: `Token ${key}` },
    body: JSON.stringify({ text }),
  });
  if (!res.ok || !res.body) throw new AiError(`Deepgram ${res.status} while reading aloud. ${(await res.text()).slice(0, 200)}`);
  addCost("deepgram", "Read a line aloud", readAloudCost(text));
  return res.body;
}
