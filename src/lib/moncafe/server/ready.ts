// Whether a restaurant's workflow could do its job, checked before it's tested or published. Only for restaurants other
// than the demo, whose messages are set up by hand in setup. Server only.
import { db } from "./db";
import type { ConnectionRow } from "./engine";
import { isDemoOrg } from "./org";
import { sendblueNumber } from "./sendblue";
import { APPROVER_KEY, toSteps, type FlowDefinition } from "../pieces";

/** Why it can't, in words for the person, or null. `live`: it's about to run on its own, so it must be able to send. */
export async function cantRun(def: FlowDefinition, live: boolean): Promise<string | null> {
  if (isDemoOrg()) return null;
  const steps = toSteps(def);
  const uses = steps.filter((s) => s.piece === "telegram-bot" || s.piece === "approval" || s.input[APPROVER_KEY]);
  if (uses.length) {
    const bots = await db.select<ConnectionRow>("mc_connections", { piece: "eq.telegram-bot", order: "created_at.desc" });
    if (!bots.length && live) return `“${uses[0].displayName}” needs Telegram. Connect it in Setup, under Messages, then publish.`;
    // KoreFi's own bot only sends (server/sharedBot): nobody would ever read the message or the button.
    const hears = uses.find((s) => s.op === "new_message" || s.piece === "approval" || s.input[APPROVER_KEY]);
    const bot = hears && (bots.find((b) => b.id === hears.input.auth) ?? bots[0]);
    if (bot?.meta.shared) return `“${hears!.displayName}” has to read your answers, and KoreFi's own Telegram bot can only send. Connect your own bot in Setup, under Messages, to use it.`;
  }
  const texts = steps.find((s) => s.piece === "whatsapp");
  if (texts && live && !(await sendblueNumber())) return `“${texts.displayName}” needs Sendblue. Connect it in Setup, under Messages, then publish.`;
  return null;
}
