// The model choices in the phone app's chats. "Voice model": what hears staff (and, for OpenAI Live, talks back).
// "Chat model": what answers their questions. Both start free, and anything unknown is free, so nothing costs money
// until someone picks it. Prices: December 2026.
export type Model<T extends string = string> = { id: T; name: string; price: string; detail: string; needs?: "openai" | "claude" };

export type HearingId = "free" | "openai" | "live";
export const HEARINGS: Model<HearingId>[] = [
  { id: "free", name: "Google", price: "Free", detail: "Words appear while you talk on a call" },
  { id: "openai", name: "OpenAI Transcribe", price: "Low cost", detail: "About half a US cent a minute. Words appear after you pause.", needs: "openai" },
  { id: "live", name: "OpenAI Live", price: "High cost", detail: "About 5 US cents a minute. Calls talk back in OpenAI’s voice. Voice notes use Transcribe.", needs: "openai" },
];
export const hearingId = (v: unknown): HearingId => HEARINGS.find((m) => m.id === v)?.id ?? "free";

export type ChatModelId = "free" | "haiku" | "opus";
export const CHAT_MODELS: Model<ChatModelId>[] = [
  { id: "free", name: "Google", price: "Free", detail: "Answers from the staff guide" },
  { id: "haiku", name: "Claude Haiku", price: "Low cost", detail: "Claude’s fastest and cheapest model", needs: "claude" },
  { id: "opus", name: "Claude Opus", price: "High cost", detail: "About 40 times the price of Haiku, for harder questions", needs: "claude" },
];
export const chatModelId = (v: unknown): ChatModelId => CHAT_MODELS.find((m) => m.id === v)?.id ?? "free";
