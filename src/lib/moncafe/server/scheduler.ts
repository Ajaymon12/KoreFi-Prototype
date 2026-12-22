// The engine's clock, started by src/instrumentation.ts while `npm run dev` (or `next start`) runs.
// Every TICK it (1) starts scheduled flows that are due and (2) polls each Telegram bot for new messages and
// starts the flows listening for them, and (3) sends the schedule demo's staff replies (server/invites), and (4) carries on paused runs whose wait is over. Polling (getUpdates) needs no public URL, which is why this runs locally.

import { db, dbConfigured } from "./db";
import { withOrg } from "./org";
import { activeOrgs } from "./orgs";
import { handleAskTap } from "./approvals";
import { checkThresholds, wantsFiles } from "./events";
import { getKnowledge } from "./knowledge";
import { DEFAULT_TZ, lastDue, tzOr } from "../time";
import { resumePausedRuns, runFlow, runsSettled, type ConnectionRow, type FlowRow } from "./engine";
import { chatTitle, downloadFile, escapeHtml, getUpdates, sendChatAction, sendMessage, type TgMessage } from "./telegram";
import { transcribe } from "./ai";
import { parseCostCommand, runCostCommand } from "./costs";
import { KIND_NAME, rowsFromFile, rowsFromSheet, sheetLinkIn } from "./files";
import { busyWithSchedule, fileAsked, receiveFile, handleManagerMessage, stockSetupWaiting, takeStockSetup, handleStaffMessage, handleTap, managerChats, pollStaffBots, pollPhones, runDueReplies } from "./invites";

const TICK = 10_000;
/** While a manager is inviting staff or finding cover. */
const FAST = 2_500;
/**
 * A daily or weekly run missed while the server was off (the Mac asleep, a deploy) is made up when it's back, up to
 * this late; older ones are skipped. Only the latest missed one runs, once, marked caughtUp.
 */
const CATCH_UP = 12 * 3_600_000;
/** On time: fired within this of when it was due. Later than this, the run says it caught up. */
const ON_TIME = 10 * 60_000;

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

/** Every running flow of the org, with only what the clock needs: their saved test data is large and this runs every tick. */
async function liveFlows(): Promise<FlowRow[]> {
  const rows = await db.select<{ id: string; name: string; org: string; published: FlowRow["definition"] | null; last: number | null; publishedAt: string | null }>("mc_flows", { enabled: "eq.true", select: "id,name,org,published:state->published,last:state->lastScheduledAt,publishedAt:state->>publishedAt" });
  return rows.filter((r) => r.published).map((r) => ({ id: r.id, name: r.name, org: r.org, enabled: true, definition: r.published, state: { published: r.published, lastScheduledAt: r.last ?? undefined, publishedAt: r.publishedAt ?? undefined } }) as FlowRow);
}

/**
 * One tick, for a host with no long-running process (Vercel): /api/moncafe/cron calls it each minute. Waits for
 * the runs it starts, so the function isn't frozen half way.
 */
export async function tickOnce(waitMs = 50_000): Promise<void> {
  await tick(g.__moncafeEngine?.busy ?? new Set<string>());
  await runsSettled(waitMs);
}

async function tick(busy: Set<string>) {
  if (busy.has("tick")) return;
  busy.add("tick");
  try {
    // One at a time, each as itself. One restaurant's trouble doesn't stop the next one's turn.
    for (const org of await activeOrgs()) await withOrg(org, () => tickOrg(busy)).catch((e) => console.warn(`[moncafe] tick failed for ${org.id}:`, e instanceof Error ? e.message : e));
  } catch (e) {
    console.warn("[moncafe] tick failed:", e instanceof Error ? e.message : e);
  } finally {
    busy.delete("tick");
  }
}

/** Everything that's due for the current org. */
async function tickOrg(busy: Set<string>) {
  const flows = await liveFlows();
  // Replies and taps first, so a paused run sees them on this tick.
  await Promise.all([runDueSchedules(flows), checkThresholds().catch((e) => console.warn("[moncafe] thresholds failed:", e instanceof Error ? e.message : e)), pollTelegram(flows, busy), runDueReplies(), pollPhones().catch((e) => console.warn("[moncafe] phone poll failed:", e instanceof Error ? e.message : e)), pollStaffBots().catch((e) => console.warn("[moncafe] staff bots poll failed:", e instanceof Error ? e.message : e))]);
  await resumePausedRuns();
}

// ───────── Schedules ─────────

/** When a scheduled flow is due, in the restaurant's time zone (Settings → General), else null. */
export function dueAt(flow: FlowRow, now: Date, tz: string): number | null {
  const s = live(flow)!.trigger.settings;
  if (s.pieceName !== "schedule") return null;
  const last = Number(flow.state?.lastScheduledAt ?? 0);
  if (s.triggerName === "every_x_minutes") {
    const every = Math.max(1, Number(s.input.minutes) || 5) * 60_000;
    return now.getTime() - last >= every ? now.getTime() : null;
  }
  if (s.triggerName === "every_day" || s.triggerName === "every_week" || s.triggerName === "every_month") {
    const t = lastDue(s.triggerName, s.input, now, tz);
    // Never before it was published: a flow switched on at 9 doesn't make up 8 o'clock's run.
    const since = Math.max(last, Date.parse(flow.state?.publishedAt ?? "") || 0);
    return t !== null && now.getTime() - t < CATCH_UP && since < t ? t : null;
  }
  return null;
}

/** The latest time at or before `now` the schedule was due, in `tz` (today's, or an earlier day's). */
async function runDueSchedules(flows: FlowRow[]) {
  const now = new Date();
  // Read only when a daily or weekly schedule needs it (this runs every tick).
  const timed = flows.some((f) => ["every_day", "every_week", "every_month"].includes(live(f)!.trigger.settings.triggerName));
  const tz = timed ? tzOr((await getKnowledge().catch(() => null))?.timezone) : DEFAULT_TZ;
  for (const f of flows) {
    const t = dueAt(f, now, tz);
    if (t === null) continue;
    // Mark first, so a slow run can't be started twice by the next tick.
    const full = await db.one<FlowRow>("mc_flows", f.id);
    if (!full) continue;
    await db.update("mc_flows", f.id, { state: { ...full.state, lastScheduledAt: t } });
    const late = now.getTime() - t > ON_TIME;
    if (late) console.log(`[moncafe] ${f.name}: catching up the run due ${new Date(t).toISOString()}`);
    runFlow(full, "schedule", { firedAt: new Date(t).toISOString(), ...(late && { caughtUp: true, ranAt: now.toISOString() }) }).catch((e) => console.warn("[moncafe] scheduled run failed:", e));
  }
}

// ───────── Telegram ─────────

/** A document or Sheet link sent to the bot, taken as the file the agent asked for. The reply says what it read. */
async function takeFile(c: ConnectionRow, m: TgMessage, link?: string): Promise<string> {
  try {
    const r = m.document
      ? await receiveFile({ name: m.document.file_name ?? "file", bytes: new Uint8Array((await downloadFile(c.secret, m.document.file_id)).bytes), from: "telegram" })
      : await receiveFile({ name: "Google Sheet", sheetUrl: link, from: "telegram" });
    return `✅ Got ${KIND_NAME[r.kind]}: ${escapeHtml(r.summary)}. ${r.started ? `Started ${r.started === 1 ? "the agent that" : `${r.started} agents that`} works on it.` : "The run carries on."}`;
  } catch (e) {
    return `⚠️ I couldn't use that. ${escapeHtml(e instanceof Error ? e.message : String(e))}`;
  }
}

/** A file, photo or Sheet link for the Inventory agent's stock list (server/stocksetup). */
async function takeStockMedia(c: ConnectionRow, m: TgMessage, chat: string, link?: string) {
  try {
    const caption = m.caption ?? (link ? m.text : undefined);
    if (m.photo?.length) {
      const f = await downloadFile(c.secret, m.photo[m.photo.length - 1].file_id);
      await takeStockSetup(chat, { file: { bytes: f.bytes, mimeType: "image/jpeg", name: "photo.jpg" }, caption });
    } else if (m.document) {
      const name = m.document.file_name ?? "file";
      const f = await downloadFile(c.secret, m.document.file_id);
      if (/\.(xlsx|xlsm|xls|csv)$/i.test(name)) await takeStockSetup(chat, { rows: rowsFromFile(new Uint8Array(f.bytes), name), caption });
      else await takeStockSetup(chat, { file: { bytes: f.bytes, mimeType: m.document.mime_type || (/\.pdf$/i.test(name) ? "application/pdf" : "image/jpeg"), name }, caption });
    } else if (link) await takeStockSetup(chat, { rows: await rowsFromSheet(link), caption });
  } catch (e) {
    await sendMessage(c.secret, m.chat.id, `⚠️ I couldn't use that. ${escapeHtml(e instanceof Error ? e.message : String(e))}`, true).catch(() => {});
  }
}

/** Every bot is read, even with no flow listening: it also takes cost settings ("food 32%"). */
async function pollTelegram(flows: FlowRow[], busy: Set<string>) {
  const listening = flows.filter((f) => live(f)!.trigger.settings.pieceName === "telegram-bot");
  const conns = await db.select<ConnectionRow>("mc_connections", { piece: "eq.telegram-bot" });
  for (const c of conns) {
    // KoreFi's own bot is every restaurant's: only its connect links are read, by server/sharedBot.
    if (c.meta.shared) continue;
    const mine = listening.filter((f) => !live(f)!.trigger.settings.input.auth || live(f)!.trigger.settings.input.auth === c.id || conns.length === 1);
    await pollConnection(c, busy, mine).catch((e) => console.warn("[moncafe] Telegram poll failed:", e instanceof Error ? e.message : e));
  }
}

/**
 * Reads the bot's new messages once (Telegram forgets them after the offset moves), remembers recent chats for
 * the chat picker, and starts `flows` for each message. Also called by the "Find my chat" button.
 */
export async function pollConnection(c: ConnectionRow, busy: Set<string> = g.__moncafeEngine?.busy ?? new Set(), flows?: FlowRow[]): Promise<Recent[]> {
  if (c.meta.shared) return [];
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
    // "Ask a manager" buttons (server/approvals) first; the rest are the schedule's and ordering's.
    for (const u of updates)
      if (u.callback_query) {
        const tap = u.callback_query;
        await (async () => (await handleAskTap(c, tap)) || (await handleTap(c, tap)))().catch((e) => console.warn("[moncafe] button failed:", e instanceof Error ? e.message : e));
      }
    for (const m of messages) {
      const chat = String(m.chat.id);
      // The staff group is for shifts. Agents don't answer there: staff would see the restaurant's figures.
      if (c.meta.staffChatId && chat === String(c.meta.staffChatId)) {
        // A voice note in the group may be a stock count (Inventory agent): heard here, read as text.
        const said = m.voice ?? m.audio;
        if (said && !m.transcript && !m.from?.is_bot) {
          void sendChatAction(c.secret, m.chat.id, "typing");
          try {
            const file = await downloadFile(c.secret, said.file_id);
            m.transcript = (await transcribe(file.bytes, said.mime_type || (file.path.endsWith(".oga") || file.path.endsWith(".ogg") ? "audio/ogg" : "audio/mpeg"))).trim() || undefined;
          } catch (e) {
            console.warn("[moncafe] staff voice note not heard:", e instanceof Error ? e.message : e);
          }
        }
        await handleStaffMessage(m).catch((e) => console.warn("[moncafe] staff message failed:", e instanceof Error ? e.message : e));
        continue;
      }
      // Only the owner's chat can ask about sales or change costs. A manager's own chat takes schedule messages only.
      const owner = !c.meta.defaultChatId || chat === String(c.meta.defaultChatId);
      if (!owner && !Object.values(managerChats(c)).some((x) => x.id === chat)) continue;
      // A file or Google Sheet link the Auto ordering agent asked for (server/files): a paused run waits for it.
      const link = m.text ? sheetLinkIn(m.text) : undefined;
      // The Inventory agent waiting for the stock list: a photo of an invoice, a PDF, an Excel / CSV file or a Sheet link.
      if ((m.document || link || m.photo?.length) && (await stockSetupWaiting(chat))) {
        await takeStockMedia(c, m, chat, link);
        continue;
      }
      // …or one a running agent starts on ("When a file arrives", server/events).
      if ((m.document || link) && ((await fileAsked()) || (await wantsFiles()))) {
        await sendMessage(c.secret, m.chat.id, await takeFile(c, m, link), true).catch((e) => console.warn("[moncafe] file reply failed:", e));
        continue;
      }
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
