// Connects the schedule's invites and cover (server/cover) to Telegram and Supabase. Server only.
// Everything is kept in one mc_connections row (piece "schedule-invites"), like the knowledge base, so it needs no new
// table. Changes go one at a time: the tick, a button tap and a new schedule can all land together.

import { DEMO_STAFF, type DemoStaffId } from "../demoStaff";
import { askTimeOff, chooseCover, clockReport, coverOptions, decideDayOff, decideTrade, emptyStore, inviteStaff, markOut, runJob, saveWeek, sickCall, staffSays, staffTake, staffTap, swapShift, takeShift, type CoverOption, type Ctx, type Job, type SavedWeek, type ShiftRef, type Store } from "./cover";
import { db } from "./db";
import { telegramConnection, type ConnectionRow } from "./engine";
import { getKnowledge } from "./knowledge";
import { parseManager, parseStaff } from "./phrases";
import { answerTap, editMessage, escapeHtml, sendMessage, type TgMessage, type TgTap } from "./telegram";

export const INVITES_PIECE = "schedule-invites";
export const STAFF_PIECE = "telegram-staff";
const WHERE = { org: "eq.moncafe", piece: `eq.${INVITES_PIECE}`, order: "created_at.asc", limit: "1" };

const readRow = async () => (await db.select<ConnectionRow>("mc_connections", WHERE))[0] as ConnectionRow | undefined;
export const readStore = async (): Promise<Store> => ({ ...emptyStore(), ...((await readRow())?.meta as Partial<Store> | undefined) });

// On globalThis: routes and the engine's clock load this file separately.
const g = globalThis as unknown as { __moncafeInvites?: Promise<unknown>; __moncafeScheduleAt?: number };

/** Reads, changes and saves the store, one caller at a time. Saved even if a later message failed, since earlier ones went out. */
function change<T>(fn: (store: Store) => Promise<T> | T): Promise<T> {
  const run = async () => {
    const row = await readRow();
    const store: Store = { ...emptyStore(), ...(row?.meta as Partial<Store> | undefined) };
    try {
      return await fn(store);
    } finally {
      if (row) await db.update("mc_connections", row.id, { meta: store });
      else await db.insert("mc_connections", { org: "moncafe", piece: INVITES_PIECE, name: "Schedule invites", secret: "", meta: store });
    }
  };
  const next = (g.__moncafeInvites ?? Promise.resolve()).then(run, run);
  g.__moncafeInvites = next.catch(() => {});
  return next;
}

const HOT = 10 * 60_000;
/** A manager is working on the schedule: the clock checks Telegram more often, so a button answers quickly. */
export const busyWithSchedule = () => Date.now() - (g.__moncafeScheduleAt ?? 0) < HOT;
const touch = () => void (g.__moncafeScheduleAt = Date.now());

/** A manager's own chat (Integrations → Telegram), by manager id. Without one, their messages go to the owner's chat. */
export type ManagerChats = Record<string, { id: string; title: string }>;
export const managerChats = (c: ConnectionRow) => (c.meta.managerChats ?? {}) as ManagerChats;

/** `from`: the chat this came from; the owner's if it starts by itself. */
async function context(from?: string): Promise<Ctx> {
  const c = await telegramConnection("");
  const owner = String(c.meta.defaultChatId ?? "");
  if (!owner) throw new Error("Choose where messages go in Integrations → Telegram.");
  const group = c.meta.staffChatId ? String(c.meta.staffChatId) : "";
  const chats = managerChats(c);
  const knowledge = await getKnowledge();
  const rows = await db.select<ConnectionRow>("mc_connections", { org: "eq.moncafe", piece: `eq.${STAFF_PIECE}` });
  const bots = DEMO_STAFF.flatMap((d) => rows.filter((r) => r.meta.plays === d.id).slice(0, 1).map((r) => ({ ...d, secret: r.secret })));
  const manager: Ctx["io"]["manager"] = async (chat, html, buttons) => (await sendMessage(c.secret, chat, html, true, buttons)).message_id;
  return {
    knowledge,
    bots: new Map<string, DemoStaffId>(bots.map((b) => [b.name, b.id])),
    now: new Date(),
    chat: from ?? owner,
    boss: from && from !== owner ? Object.keys(chats).find((id) => chats[id].id === from) : undefined,
    chatFor: (outlet) => chats[knowledge.outlets.find((o) => o.name === outlet)?.managerId ?? ""]?.id ?? owner,
    io: {
      manager,
      editManager: async (chat, id, html) => void (await editMessage(c.secret, chat, id, html).catch((e) => console.warn("[moncafe] message not updated:", e instanceof Error ? e.message : e))),
      group: async (html, buttons) => {
        if (!group) throw new Error("Choose the staff group in Integrations → Telegram.");
        await sendMessage(c.secret, group, html, true, buttons);
      },
      // A bot missing from the group shouldn't stop the demo: the reply still counts, and the owner is told.
      staff: async (name, text) => {
        const bot = bots.find((b) => b.name === name);
        try {
          if (bot) await sendMessage(bot.secret, group, text);
        } catch (e) {
          await manager(owner, `⚠️ ${escapeHtml(name)}'s bot couldn't post in the staff group. Check that it's a member.\n<i>${escapeHtml(e instanceof Error ? e.message : String(e))}</i>\n\nIts reply was: “${escapeHtml(text)}”`);
        }
      },
    },
  };
}

/** Keeps a new schedule, and sends each manager who has their own chat the part that's theirs. */
export async function saveSchedule(s: SavedWeek) {
  touch();
  await change((store) => saveWeek(store, s));
  const c = await telegramConnection("").catch(() => null);
  if (!c) return;
  const { managers } = await getKnowledge();
  for (const [id, chat] of Object.entries(managerChats(c))) {
    const name = managers.find((m) => m.id === id)?.name;
    const outlets = s.outlets.filter((o) => o.manager === name);
    if (!outlets.length) continue;
    const open = outlets.reduce((n, o) => n + o.open, 0);
    const text = `🗓 <b>Staff schedule, ${s.weekLabel}</b>\n\n${outlets.map((o) => `• ${escapeHtml(o.name)}: ${o.shifts} shifts${o.open ? `, ${o.open} open` : ""}`).join("\n")}\n\n${open ? `⚠️ ${open} shifts have nobody.` : "✅ Every shift has someone."}`;
    await sendMessage(c.secret, chat.id, text, true, [[{ text: "Invite staff", data: `invite:${s.weekStart}` }]]).catch((e) => console.warn("[moncafe] manager not told:", e instanceof Error ? e.message : e));
  }
}

/** Called on every tick: what's due (staff replies, reminders, clock-ins). Reads only the queue unless there's something to do. */
export async function runDueReplies() {
  const [row] = await db.select<{ queue: Job[] | null }>("mc_connections", { ...WHERE, select: "queue:meta->queue" });
  const due = (j: Job) => j.at <= Date.now();
  if (!row?.queue?.some(due)) return;
  const ctx = await context();
  await change(async (store) => {
    const jobs = store.queue.filter(due).sort((a, b) => a.at - b.at);
    store.queue = store.queue.filter((j) => !jobs.includes(j));
    for (const j of jobs) await runJob(store, j, ctx).catch((e) => console.warn("[moncafe] staff reply failed:", e instanceof Error ? e.message : e));
  });
}

/** A button tap: a manager's, or a staff member's answer in the staff group. */
export async function handleTap(c: ConnectionRow, tap: TgTap) {
  const [kind, a, b, d] = (tap.data ?? "").split(":");
  const chat = String(tap.message?.chat.id ?? "");
  const staff = kind === "rsvp" || kind === "ans" || kind === "take";
  if (!staff && !["invite", "cover", "off", "trade"].includes(kind)) return;
  touch();
  const allowed = staff ? chat === String(c.meta.staffChatId) : chat === String(c.meta.defaultChatId) || Object.values(managerChats(c)).some((m) => m.id === chat);
  let notice = "Only the manager can do this.";
  if (tap.message && allowed) {
    try {
      if (staff) {
        const ctx = await context();
        const r = await change((store) => (kind === "take" ? staffTake(store, a, tap.from.id, ctx) : staffTap(store, kind, a, Number(b), d === "y", tap.from.id, ctx)));
        notice = r.notice;
        if (r.line) await editMessage(c.secret, chat, tap.message.message_id, `${escapeHtml(tap.message.text ?? "")}\n\n${r.line}`).catch(() => {});
      } else {
        const ctx = await context(chat);
        notice = await change((store) => (kind === "invite" ? inviteStaff(store, a, ctx) : kind === "off" ? decideDayOff(store, a, b === "y", ctx) : kind === "trade" ? decideTrade(store, a, b === "y", ctx) : chooseCover(store, a, b, ctx)));
        // The notice on a tap disappears, so what happened to the invites stays in the chat too.
        if (kind === "invite") await ctx.io.manager(chat, escapeHtml(notice));
      }
    } catch (e) {
      notice = e instanceof Error ? e.message : String(e);
      if (!staff) await sendMessage(c.secret, chat, `⚠️ ${notice}`).catch(() => {});
    }
  }
  await answerTap(c.secret, tap.id, notice);
}

/** "Tessa is sick Tuesday", "Swap Tessa on Wednesday", "Who hasn't clocked in?", "Any time off?". False: it's something else, for the other agents. */
export async function handleManagerMessage(m: TgMessage, text: string): Promise<boolean> {
  const says = parseManager(text, new Date());
  if (!says) return false;
  touch();
  const ctx = await context(String(m.chat.id));
  await change((store) => (says.do === "sick" ? sickCall(store, says, ctx) : says.do === "swap" ? swapShift(store, says, ctx) : says.do === "clock" ? clockReport(store, ctx) : askTimeOff(store, ctx)));
  return true;
}

/** What the owner can do from KoreFi. The same steps as the buttons in Telegram, so both stay in step. */
export type ScheduleAction = { week: string } & ({ do: "invite" } | { do: "out"; shift: ShiftRef } | { do: "take"; shift: ShiftRef; name: string });
export async function fromKoreFi(a: ScheduleAction): Promise<string> {
  touch();
  const ctx = await context();
  return change((store) => (a.do === "invite" ? inviteStaff(store, a.week, ctx) : a.do === "out" ? markOut(store, a.week, a.shift, ctx) : takeShift(store, a.week, a.shift, a.name, ctx)));
}

const playedBy = async () => {
  const rows = await db.select<ConnectionRow>("mc_connections", { org: "eq.moncafe", piece: `eq.${STAFF_PIECE}` });
  return new Map<string, DemoStaffId>(DEMO_STAFF.filter((d) => rows.some((r) => r.meta.plays === d.id)).map((d) => [d.name, d.id]));
};
/** Staff who can be messaged: bots, and people who joined. */
export const onTelegramNow = async (store: Store) => [...(await playedBy()).keys(), ...Object.keys(store.members)];
/** Who can take a shift. Reads only. */
export async function whoCanTake(week: string, shift: ShiftRef): Promise<CoverOption[]> {
  const [store, knowledge, bots] = await Promise.all([readStore(), getKnowledge(), playedBy()]);
  return coverOptions(store, week, shift, { knowledge, bots });
}

/** A real person writing in the staff group. Anything that isn't for the agent is left alone. */
export async function handleStaffMessage(m: TgMessage) {
  const says = m.text && m.from && !m.from.is_bot ? parseStaff(m.text, new Date()) : null;
  if (!says) return;
  touch();
  const ctx = await context();
  await change((store) => staffSays(store, m.from!.id, says, ctx));
}
