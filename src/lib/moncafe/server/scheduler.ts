// The engine's clock, started by src/instrumentation.ts while `npm run dev` (or `next start`) runs.
// Every TICK it (1) starts scheduled flows that are due and (2) polls each Telegram bot for new messages and
// starts the flows listening for them, and (3) sends the schedule demo's staff replies (server/invites). Polling (getUpdates) needs no public URL, which is why this runs locally.

import { db, dbConfigured } from "./db";
import { runFlow, type ConnectionRow, type FlowRow } from "./engine";
import { chatTitle, downloadFile, escapeHtml, getUpdates, sendChatAction, sendMessage, type TgMessage } from "./telegram";
import { transcribe } from "./ai";
import { parseCostCommand, runCostCommand } from "./costs";
import { busyWithSchedule, handleManagerMessage, handleStaffMessage, handleTap, managerChats, runDueReplies } from "./invites";

const TICK = 10_000;
/** While a manager is inviting staff or finding cover. */
const FAST = 2_500;
/** A daily run missed by more than this (the Mac was asleep, the server was off) is skipped, not run late. */
const GRACE = 10 * 60_000;

type Recent = { id: string; title: string; type: string; at: number };

/** What runs on its own: the published version (Activepieces runs the published flow, not the draft). */
const live = (f: FlowRow) => f.state?.published;

const g = globalThis as unknown as { __moncafeEngine?: { timer: ReturnType<typeof setInterval>; busy: Set<string>; build: symbol } };
/** New on every load of this file, so after a code change (dev hot reload) the next start replaces the old clock. */
const BUILD = Symbol("moncafe-engine");

export function startEngine() {
  if (!dbConfigured()) return;
  const cur = g.__moncafeEngine;
  if (cur?.build === BUILD) return;
  if (cur) clearInterval(cur.timer);
  const busy = cur?.busy ?? new Set<string>();
  let last = 0;
  const timer = setInterval(() => {
    if (Date.now() - last < TICK - FAST / 2 && !busyWithSchedule()) return;
    last = Date.now();
    void tick(busy);
  }, FAST);
  g.__moncafeEngine = { timer, busy, build: BUILD };
  console.log(`[moncafe] engine ${cur ? "restarted with new code" : "started"}: schedules and Telegram polling every ${TICK / 1000} s`);
}

export const engineRunning = () => !!g.__moncafeEngine;

// Dev hot reload: when this file's code changes and it loads again, swap the running clock for the new code
// (otherwise the old code keeps polling until something calls startEngine).
if (g.__moncafeEngine && g.__moncafeEngine.build !== BUILD) startEngine();

/** Every running flow, with only what the clock needs: their saved test data is large and this runs every tick. */
async function liveFlows(): Promise<FlowRow[]> {
  const rows = await db.select<{ id: string; name: string; org: string; published: FlowRow["definition"] | null; last: number | null }>("mc_flows", { org: "eq.moncafe", enabled: "eq.true", select: "id,name,org,published:state->published,last:state->lastScheduledAt" });
  return rows.filter((r) => r.published).map((r) => ({ id: r.id, name: r.name, org: r.org, enabled: true, definition: r.published, state: { published: r.published, lastScheduledAt: r.last ?? undefined } }) as FlowRow);
}

async function tick(busy: Set<string>) {
  if (busy.has("tick")) return;
  busy.add("tick");
  try {
    const flows = await liveFlows();
    await Promise.all([runDueSchedules(flows), pollTelegram(flows, busy), runDueReplies()]);
  } catch (e) {
    console.warn("[moncafe] tick failed:", e instanceof Error ? e.message : e);
  } finally {
    busy.delete("tick");
  }
}

// ───────── Schedules ─────────

function dueAt(flow: FlowRow, now: Date): number | null {
  const s = live(flow)!.trigger.settings;
  if (s.pieceName !== "schedule") return null;
  const last = Number(flow.state?.lastScheduledAt ?? 0);
  if (s.triggerName === "every_x_minutes") {
    const every = Math.max(1, Number(s.input.minutes) || 5) * 60_000;
    return now.getTime() - last >= every ? now.getTime() : null;
  }
  if (s.triggerName === "every_day" || s.triggerName === "every_week") {
    if (s.triggerName === "every_week" && now.getDay() !== Number(s.input.day_of_the_week ?? 4)) return null;
    const at = new Date(now);
    at.setHours(Number(s.input.hour) || 0, Number(s.input.minute) || 0, 0, 0);
    const t = at.getTime();
    return t <= now.getTime() && now.getTime() - t < GRACE && last < t ? t : null;
  }
  return null;
}

async function runDueSchedules(flows: FlowRow[]) {
  const now = new Date();
  for (const f of flows) {
    const t = dueAt(f, now);
    if (t === null) continue;
    // Mark first, so a slow run can't be started twice by the next tick.
    const full = await db.one<FlowRow>("mc_flows", f.id);
    if (!full) continue;
    await db.update("mc_flows", f.id, { state: { ...full.state, lastScheduledAt: t } });
    runFlow(full, "schedule", { firedAt: new Date(t).toISOString() }).catch((e) => console.warn("[moncafe] scheduled run failed:", e));
  }
}

// ───────── Telegram ─────────

/** Every bot is read, even with no flow listening: it also takes cost settings ("food 32%"). */
async function pollTelegram(flows: FlowRow[], busy: Set<string>) {
  const listening = flows.filter((f) => live(f)!.trigger.settings.pieceName === "telegram-bot");
  const conns = await db.select<ConnectionRow>("mc_connections", { org: "eq.moncafe", piece: "eq.telegram-bot" });
  for (const c of conns) {
    const mine = listening.filter((f) => !live(f)!.trigger.settings.input.auth || live(f)!.trigger.settings.input.auth === c.id || conns.length === 1);
    await pollConnection(c, busy, mine).catch((e) => console.warn("[moncafe] Telegram poll failed:", e instanceof Error ? e.message : e));
  }
}

/**
 * Reads the bot's new messages once (Telegram forgets them after the offset moves), remembers recent chats for
 * the chat picker, and starts `flows` for each message. Also called by the "Find my chat" button.
 */
export async function pollConnection(c: ConnectionRow, busy: Set<string> = g.__moncafeEngine?.busy ?? new Set(), flows?: FlowRow[]): Promise<Recent[]> {
  const lock = `tg:${c.id}`;
  if (busy.has(lock)) return (c.meta.recentChats as Recent[]) ?? [];
  busy.add(lock);
  try {
    const offset = Number(c.meta.updateOffset ?? 0) || undefined;
    const updates = await getUpdates(c.secret, offset);
    if (!updates.length) return (c.meta.recentChats as Recent[]) ?? [];

    const messages = updates.map((u) => u.message ?? u.channel_post).filter((m): m is TgMessage => !!m);
    const recent = new Map<string, Recent>(((c.meta.recentChats as Recent[]) ?? []).map((r) => [r.id, r]));
    for (const m of messages) recent.set(String(m.chat.id), { id: String(m.chat.id), title: chatTitle(m.chat), type: m.chat.type, at: m.date * 1000 });
    const recentChats = [...recent.values()].sort((a, b) => b.at - a.at).slice(0, 10);
    const nextOffset = updates[updates.length - 1].update_id + 1;
    // Read again first, so a chat picked in KoreFi meanwhile isn't undone.
    const now = (await db.one<ConnectionRow>("mc_connections", c.id)) ?? c;
    await db.update("mc_connections", c.id, { meta: { ...now.meta, updateOffset: nextOffset, recentChats } });

    const listeners = flows ?? (await liveFlows()).filter((f) => live(f)?.trigger.settings.pieceName === "telegram-bot");
    for (const u of updates) if (u.callback_query) await handleTap(c, u.callback_query).catch((e) => console.warn("[moncafe] button failed:", e instanceof Error ? e.message : e));
    for (const m of messages) {
      const chat = String(m.chat.id);
      // The staff group is for shifts. Agents don't answer there: staff would see the restaurant's figures.
      if (c.meta.staffChatId && chat === String(c.meta.staffChatId)) {
        await handleStaffMessage(m).catch((e) => console.warn("[moncafe] staff message failed:", e instanceof Error ? e.message : e));
        continue;
      }
      // Only the owner's chat can ask about sales or change costs. A manager's own chat takes schedule messages only.
      const owner = !c.meta.defaultChatId || chat === String(c.meta.defaultChatId);
      if (!owner && !Object.values(managerChats(c)).some((x) => x.id === chat)) continue;
      if (!m.text && !m.voice && !m.audio) continue;
      // A voice note is transcribed once here, so it can set costs too; flows reuse the transcript.
      const media = m.voice ?? m.audio;
      if (media && !m.transcript) {
        void sendChatAction(c.secret, m.chat.id, "typing");
        try {
          const file = await downloadFile(c.secret, media.file_id);
          m.transcript = (await transcribe(file.bytes, media.mime_type || (file.path.endsWith(".oga") || file.path.endsWith(".ogg") ? "audio/ogg" : "audio/mpeg"))).trim() || undefined;
        } catch (e) {
          console.warn("[moncafe] voice transcription failed:", e instanceof Error ? e.message : e);
        }
      }
      // "food 32%", "change staff to $8,000 a month", "costs": answered here, not passed to the flows.
      const said = m.text ?? m.transcript;
      const cmd = said && owner ? parseCostCommand(said) : null;
      if (cmd) {
        const reply = await runCostCommand(cmd).catch((e) => `⚠️ Couldn't save that: ${escapeHtml(e instanceof Error ? e.message : String(e))}`);
        const heard = m.transcript ? `🎙 “${escapeHtml(m.transcript)}”\n\n` : "";
        await sendMessage(c.secret, m.chat.id, heard + reply, true).catch((e) => console.warn("[moncafe] cost reply failed:", e));
        continue;
      }
      const schedule = said
        ? await handleManagerMessage(m, said).catch(async (e) => {
            await sendMessage(c.secret, m.chat.id, `⚠️ ${e instanceof Error ? e.message : String(e)}`).catch(() => {});
            return true;
          })
        : false;
      if (schedule || !owner) continue;
      for (const f of listeners) runFlow(f, "telegram", { message: m }).catch((e) => console.warn("[moncafe] Telegram run failed:", e));
    }
    return recentChats;
  } finally {
    busy.delete(lock);
  }
}
