// "Ask a manager" (approval → ask): a question with one button per answer, sent to the owner or a manager on
// Telegram. The run pauses on the step (status "waiting", like the Auto ordering waits); the tap is written onto
// that waiting step, and the engine's clock carries the run on with the answer. No table of its own: the
// question lives in the paused run. Server only.

import { randomBytes } from "node:crypto";
import { db } from "./db";
import { getKnowledge } from "./knowledge";
import { messagesPlace } from "./org";
import { answerTap, editMessage, escapeHtml, sendMessage, type TgTap } from "./telegram";
import type { ConnectionRow } from "./engine";
import type { ManagerChats } from "./invites";
import type { RunView, StepRun } from "../pieces";

export type AskOut = {
  askId: string;
  chat: string;
  to: string;
  messageId: number;
  question: string;
  choices: string[];
  answer: string | null;
  by?: string;
  at?: number;
  fmt: { counts: string };
};

const minutes = (v: unknown, d: number) => (Number(v) > 0 ? Number(v) : d) * 60_000;
export const choicesOf = (v: unknown) =>
  String(v ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 4);

async function bot(auth: unknown): Promise<ConnectionRow> {
  const rows = await db.select<ConnectionRow>("mc_connections", { piece: "eq.telegram-bot", order: "created_at.desc" });
  const c = (typeof auth === "string" && auth && rows.find((r) => r.id === auth)) || rows[0];
  if (!c) throw new Error("No Telegram bot is connected. Connect one in Integrations → Telegram.");
  return c;
}

/** The owner's chat, or a manager's (by name, from My restaurant → Managers) once their chat is set in Integrations. */
async function chatFor(c: ConnectionRow, to: string): Promise<{ chat: string; who: string }> {
  const owner = String(c.meta.defaultChatId ?? "");
  const name = to.trim();
  if (!name || name.toLowerCase() === "owner") {
    if (!owner) throw new Error(`Choose where messages go in ${messagesPlace()}.`);
    return { chat: owner, who: "the owner" };
  }
  const k = await getKnowledge();
  const m = k.managers.find((x) => x.name.trim().toLowerCase() === name.toLowerCase() || x.name.split(" ")[0].toLowerCase() === name.toLowerCase());
  if (!m) throw new Error(`There's no manager called ${name} in My restaurant → Managers.`);
  const chat = ((c.meta.managerChats ?? {}) as ManagerChats)[m.id]?.id;
  if (!chat) throw new Error(`${m.name} has no Telegram chat yet. Set it in Integrations → Telegram.`);
  return { chat, who: m.name };
}

/** Sends the question. The run then waits on it. */
export async function sendAsk(input: Record<string, unknown>): Promise<AskOut> {
  const question = String(input.question ?? "").trim();
  if (!question) throw new Error("Write the question to ask.");
  const choices = choicesOf(input.choices);
  if (choices.length < 2) throw new Error("Give at least two buttons, separated by commas (e.g. Approve, Skip).");
  const c = await bot(input.auth);
  const { chat, who } = await chatFor(c, String(input.to ?? "owner"));
  const askId = randomBytes(6).toString("hex");
  const m = await sendMessage(c.secret, chat, `❓ ${escapeHtml(question)}`, true, [choices.map((t, i) => ({ text: t, data: `ask:${askId}:${i}` }))]);
  return { askId, chat, to: who, messageId: m.message_id, question, choices, answer: null, fmt: { counts: `Asked ${who} · waiting for an answer` } };
}

/** Whether the run can go on: someone answered, or the time ran out. */
export function askOver(out: unknown, input: Record<string, unknown> | undefined, since: number, now = Date.now()): boolean {
  const o = out as Partial<AskOut> | undefined;
  return !!o?.answer || now >= since + minutes(input?.minutes, 240);
}

/** What later steps see: the answer (or "If nobody answers"), who gave it, and the question. */
export function askResult(out: AskOut, input: Record<string, unknown>) {
  const answer = out.answer ?? (String(input.if_no_answer ?? "").trim() || "No answer");
  return {
    answer,
    answered: !!out.answer,
    by: out.by ?? null,
    question: out.question,
    to: out.to,
    fmt: { counts: out.answer ? `${out.by ?? out.to} chose ${answer}` : `No answer from ${out.to} · went on as “${answer}”` },
  };
}

/** A tap on one of the question's buttons ("ask:<id>:<n>"): written onto the waiting step. */
export async function handleAskTap(c: ConnectionRow, tap: TgTap): Promise<boolean> {
  const [kind, id, n] = (tap.data ?? "").split(":");
  if (kind !== "ask") return false;
  const runs = await db.select<RunView>("mc_runs", { status: "eq.paused", order: "started_at.desc" });
  // A question from Ask a manager (the step's output), or a sending step's approver (its gate).
  let found: { run: RunView; step: StepRun; out: AskOut; gate: boolean } | null = null;
  for (const run of runs)
    for (const step of run.steps) {
      const out = step.output as AskOut | undefined;
      if (step.status === "waiting" && out?.askId === id) found = { run, step, out, gate: false };
      if (step.status === "waiting" && step.gate?.askId === id) found = { run, step, out: { ...step.gate, fmt: { counts: "" } }, gate: true };
    }
  const chat = String(tap.message?.chat.id ?? "");
  if (!found) {
    await answerTap(c.secret, tap.id, "This question has closed.");
    return true;
  }
  if (chat !== found.out.chat) {
    await answerTap(c.secret, tap.id, `Only ${found.out.to} can answer this.`);
    return true;
  }
  if (found.out.answer) {
    await answerTap(c.secret, tap.id, `Already answered: ${found.out.answer}.`);
    return true;
  }
  const answer = found.out.choices[Number(n)] ?? "";
  const by = tap.from.first_name || found.out.to;
  const out: AskOut = { ...found.out, answer, by, at: Date.now(), fmt: { counts: `${by} chose ${answer}` } };
  const steps = found.run.steps.map((s) => (s === found!.step ? (found!.gate ? { ...s, gate: { ...s.gate!, answer, by, at: out.at } } : { ...s, output: out }) : s));
  await db.update("mc_runs", found.run.id, { steps });
  await editMessage(c.secret, chat, found.out.messageId, `❓ ${escapeHtml(found.out.question)}\n\n✅ <b>${escapeHtml(answer)}</b> · ${escapeHtml(by)}`).catch(() => {});
  await answerTap(c.secret, tap.id, `Got it: ${answer}`);
  return true;
}
