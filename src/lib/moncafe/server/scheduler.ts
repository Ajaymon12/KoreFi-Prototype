// The engine's clock, started by src/instrumentation.ts while `npm run dev` (or `next start`) runs.
// Every TICK it (1) starts scheduled flows that are due and (2) polls each Telegram bot for new messages and
// starts the flows listening for them. Polling (getUpdates) needs no public URL, which is why this runs locally.

import { db, dbConfigured } from "./db";
import { runFlow, type ConnectionRow, type FlowRow } from "./engine";
import { chatTitle, getUpdates, type TgMessage } from "./telegram";

const TICK = 10_000;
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
  const timer = setInterval(() => void tick(busy), TICK);
  g.__moncafeEngine = { timer, busy, build: BUILD };
  console.log(`[moncafe] engine ${cur ? "restarted with new code" : "started"}: schedules and Telegram polling every ${TICK / 1000} s`);
}

export const engineRunning = () => !!g.__moncafeEngine;

async function tick(busy: Set<string>) {
  if (busy.has("tick")) return;
  busy.add("tick");
  try {
    const flows = (await db.select<FlowRow>("mc_flows", { org: "eq.moncafe", enabled: "eq.true" })).filter(live);
    await Promise.all([runDueSchedules(flows), pollTelegram(flows, busy)]);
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
    await db.update("mc_flows", f.id, { state: { ...f.state, lastScheduledAt: t } });
    runFlow(f, "schedule", { firedAt: new Date(t).toISOString() }).catch((e) => console.warn("[moncafe] scheduled run failed:", e));
  }
}

// ───────── Telegram ─────────

async function pollTelegram(flows: FlowRow[], busy: Set<string>) {
  const listening = flows.filter((f) => live(f)!.trigger.settings.pieceName === "telegram-bot");
  if (!listening.length) return;
  const conns = await db.select<ConnectionRow>("mc_connections", { org: "eq.moncafe", piece: "eq.telegram-bot" });
  for (const c of conns) {
    const mine = listening.filter((f) => !live(f)!.trigger.settings.input.auth || live(f)!.trigger.settings.input.auth === c.id || conns.length === 1);
    if (mine.length) await pollConnection(c, busy, mine).catch((e) => console.warn("[moncafe] Telegram poll failed:", e instanceof Error ? e.message : e));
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
    await db.update("mc_connections", c.id, { meta: { ...c.meta, updateOffset: nextOffset, recentChats } });

    const listeners = flows ?? (await db.select<FlowRow>("mc_flows", { org: "eq.moncafe", enabled: "eq.true" })).filter((f) => live(f)?.trigger.settings.pieceName === "telegram-bot");
    for (const m of messages) {
      if (!m.text && !m.voice && !m.audio) continue;
      for (const f of listeners) runFlow(f, "telegram", { message: m }).catch((e) => console.warn("[moncafe] Telegram run failed:", e));
    }
    return recentChats;
  } finally {
    busy.delete(lock);
  }
}
