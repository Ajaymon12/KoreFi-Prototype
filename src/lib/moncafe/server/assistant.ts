// The mobile voice assistant's brain (/mobile). Same data and AI as the "Ask KoreFi on Telegram" flow, but the
// answer is written to be spoken: no emoji, no markdown, short sentences. Server only.

import { ask, transcribe } from "./ai";
import { chargebackReport, salesReport } from "./data";
import { restaurantName } from "./org";
import { withKnowledge } from "./knowledge";

export type Turn = { role: "user" | "assistant"; text: string };

const INSTRUCTIONS =
  "You are KoreFi, a voice assistant for a restaurant's owner, answering out loud on their phone. The question was spoken, so read past small transcription slips. " +
  "Answer only from the data given. Reply in 1 to 3 short spoken sentences, under 50 words in all: the direct answer first, then at most one or two supporting figures. " +
  "Write for the ear: no emoji, no markdown, no lists, no tables, no greeting. Round dollar amounts to whole dollars with thousands commas (e.g. $12,468). Outlet names as written in the data. " +
  "For “last week” use the last full Monday–Sunday; for “last month” use the previous calendar month; add up byDay or byWeek as needed. Earlier turns of the conversation are given for follow-up questions. " +
  "If the data can't answer it (older periods, labour, food cost, payouts), say so in one sentence and say what you can answer. Don't suggest actions for the owner; KoreFi's team handles fixes.";

export async function hear(audio: Buffer, mimeType: string) {
  return transcribe(audio, mimeType);
}

export async function answer(question: string, history: Turn[] = [], now = new Date()) {
  const sales = salesReport("since_last_month", now);
  const chargebacks = chargebackReport("since_last_month", now);
  const earlier = history
    .slice(-6)
    .map((t) => `${t.role === "user" ? "Owner" : "KoreFi"}: ${t.text}`)
    .join("\n");
  const prompt =
    `Today is ${now.toDateString()}.\n` +
    (earlier ? `Conversation so far:\n${earlier}\n\n` : "") +
    `Question: ${question}\n\n${restaurantName()}'s sales, day by day, since the 1st of last month:\n${JSON.stringify(sales)}\n\n` +
    `Chargebacks since the 1st of last month, by week (the latest full week is last week):\n${JSON.stringify(chargebacks)}`;
  const { text } = await ask({ prompt, instructions: await withKnowledge(INSTRUCTIONS, { owner: true }) });
  // Belt and braces: the reply is read aloud, so strip anything a model might still format.
  return text.replace(/[*#_`]/g, "").replace(/\p{Extended_Pictographic}/gu, "").replace(/\s+\n/g, "\n").trim();
}
