// What the paid services charge, for the API monitor's estimates. List prices in US dollars, checked December 2026:
//   Claude    platform.claude.com/docs → Pricing        Gemini    aistudio.google.com/docs/pricing (paid tier)
//   OpenAI    developers.openai.com/api/docs/pricing     Deepgram  deepgram.com/pricing (pay as you go)
// Estimates only: the provider's bill is the truth. Gemini charges nothing on its free plan, and credits aren't counted.

/** Dollars per million tokens. A model that isn't here has no estimate rather than a wrong one. */
const TOKENS: Record<string, { in: number; out: number; /** Prompts over `over` tokens cost this instead. */ long?: { over: number; in: number; out: number } }> = {
  "claude-haiku-5-5": { in: 0.1, out: 0.5, long: { over: 100_000, in: 0.5, out: 2.5 } },
  "claude-opus-5-6": { in: 4, out: 20 },
  "gemini-3.5-flash-lite": { in: 0.3, out: 2.5 },
};

export function tokenCost(model: string, tokensIn = 0, tokensOut = 0): number | null {
  const p = TOKENS[model];
  if (!p) return null;
  const rate = p.long && tokensIn > p.long.over ? p.long : p;
  return (tokensIn * rate.in + tokensOut * rate.out) / 1_000_000;
}

/** gpt-transcribe. */
export const transcribeCost = (minutes: number) => minutes * 0.0045;
/** gpt-live-1.2 with sound only, as if someone was talking throughout (standby is $0.02), so it's the most it can be. */
export const liveCallCost = (seconds: number) => (seconds / 60) * 0.05;
/** Deepgram Aura-2. */
export const readAloudCost = (text: string) => (text.length / 1000) * 0.03;
