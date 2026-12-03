// The AI step: any OpenAI-compatible chat endpoint. Server only.
//  - Gemini (free key from Google AI Studio): AI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
//  - OpenCode Zen: AI_BASE_URL=https://opencode.ai/zen/v1
// AI_* wins; the older OPENCODE_* names still work.

const env = (k: string) => process.env[`AI_${k}`] || process.env[`OPENCODE_${k}`] || "";
export const aiConfigured = () => !!env("API_KEY");
const base = () => (env("BASE_URL") || "https://opencode.ai/zen/v1").replace(/\/+$/, "");
export const aiModel = () => env("MODEL") || "big-pickle";
const provider = () => (base().includes("googleapis.com") ? "Gemini" : base().includes("opencode.ai") ? "OpenCode" : "AI");

export class AiError extends Error {}

export async function ask({ prompt, instructions, model }: { prompt: string; instructions?: string; model?: string }): Promise<{ text: string; model: string }> {
  if (!aiConfigured()) throw new AiError("The AI step needs AI_API_KEY (and AI_BASE_URL, AI_MODEL) in .env.local.");
  const m = model || aiModel();
  const res = await fetch(`${base()}/chat/completions`, {
    method: "POST",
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
  const data = JSON.parse(body) as { choices?: { message?: { content?: string } }[] };
  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) throw new AiError(`${provider()} returned an empty answer.`);
  return { text, model: m };
}

/**
 * Speech to text with Gemini's native API (it takes Telegram's OGG/Opus voice notes as they are). Needs a Gemini key:
 * the OpenAI-compatible endpoint other providers offer doesn't take audio the same way.
 */
export async function transcribe(audio: Buffer, mimeType: string): Promise<string> {
  if (!aiConfigured()) throw new AiError("Voice needs AI_API_KEY (a Gemini key) in .env.local.");
  if (provider() !== "Gemini") throw new AiError("Voice messages need Gemini: set AI_BASE_URL to Gemini's and use a Gemini key.");
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${aiModel()}:generateContent`, {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json", "x-goog-api-key": env("API_KEY") },
    body: JSON.stringify({
      contents: [{ parts: [{ text: "Transcribe this voice message word for word, in its own language. Reply with only the transcript. If there is no speech, reply with an empty string." }, { inline_data: { mime_type: mimeType, data: audio.toString("base64") } }] }],
    }),
  });
  const body = await res.text();
  if (!res.ok) throw new AiError(`Gemini ${res.status} while transcribing. ${body.slice(0, 200)}`);
  const data = JSON.parse(body) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  return (data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "").trim();
}
