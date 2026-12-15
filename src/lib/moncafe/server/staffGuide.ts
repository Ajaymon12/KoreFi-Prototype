// Answers staff questions ("How do we make a matcha latte?") from the Staff guide in My restaurant. Server only.
// The Schedule agent calls it for questions in the staff group or on WhatsApp (cover.ts, `ctx.answer`). Staff see only
// the guide, the menu and the suppliers: not pay, costs or the other managers' notes.

import { ask } from "./ai";
import type { Knowledge } from "../knowledge";

const INSTRUCTIONS = `You answer questions from a cafe's staff in their work chat.
Answer only from the staff guide below. Write one to three short sentences in plain words, without markdown. Give amounts, times and steps exactly as the guide has them.
If the guide doesn't cover it, reply: "That isn't in the staff guide yet. Ask your shift lead."
If the message isn't a question about work at the cafe (people chatting, or asking each other), reply with only: SKIP`;

/** Null: not a question for the agent. */
export async function answerStaff(question: string, k: Knowledge): Promise<string | null> {
  const parts: [string, string][] = [
    ["Menu", k.menu],
    ["Recipes", k.recipes],
    ["How-tos", k.howTo],
    ["Opening checklist", k.opening],
    ["Monthly upkeep", k.upkeep],
    ["Suppliers", k.suppliers],
  ];
  const guide = parts
    .filter(([, v]) => v.trim())
    .map(([label, v]) => `${label}:\n${v.trim()}`)
    .join("\n\n");
  const { text } = await ask({ prompt: question, instructions: `${INSTRUCTIONS}\n\n<staff_guide>\n${guide}\n</staff_guide>` });
  const t = text.replace(/\*\*|__/g, "").trim();
  return /^SKIP\b/i.test(t) ? null : t;
}
