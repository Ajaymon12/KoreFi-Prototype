// Connects the schedule's invites and cover (server/cover) to Telegram and Supabase. Server only.
// Everything is kept in one mc_connections row (piece "schedule-invites"), like the knowledge base, so it needs no new
// table. Changes go one at a time: the tick, a button tap and a new schedule can all land together.

import { judgeCover } from "./judgment";
import { DEMO_STAFF, type DemoStaffId } from "../demoStaff";
import { askTimeOff, botTap, chooseCover, clockReport, coverOptions, decideDayOff, decideTrade, emptyStore, fillShift, inviteStaff, inviteSummary, simulateLate, staffLate, markOut, memberName, openingNow, pendingReply, runJob, saveWeek, sickCall, staffReply, staffSays, staffSkip, staffTake, staffTap, swapShift, takeShift, type CoverOption, type Ctx, type Job, type SavedWeek, type ShiftRef, type Store } from "./cover";
import { checkFile, decideOrder, fileKindOf, isOrderJob, orderingSays, orderingStep, runOrderJob, waitingOn, waitOver, type Gate, type Source, type StepResult } from "./ordering";
import { countingNow, decideInventory, INVENTORY_STEPS, inventorySays, inventoryStep, inventoryWaitOver, isCountJob, runCountJob } from "./inventory";
import { applySetupInput, readSetupInput, saveStockSetup, SETUP_STEP, stockSetupOpen, stockSetupStep, stockSetupWaitOver, type SetupInput } from "./stocksetup";
import { FileError, KIND_NAME, keepFile, readFile, rowsFromFile, rowsFromSheet, type FileKind } from "./files";
import { managerDoes } from "./managerShifts";
import type { ManagerShiftAction } from "../managerShifts";
import { db } from "./db";
import { currentOrg, isDemoOrg } from "./org";
import { fileArrived, wantsFiles } from "./events";
import { telegramConnection, type ConnectionRow } from "./engine";
import { aiConfigured, transcribe } from "./ai";
import { getKnowledge } from "./knowledge";
import { followUpOn } from "../knowledge";
import { answerStaff } from "./staffGuide";
import { parseManager, parseStaff } from "./phrases";
import { inboundWhatsApp, placeCall, whatsappConfigured } from "./twilio";
import { inboundSendblue, sendblueNumber } from "./sendblue";
import { sendToPhone } from "./phone";
import { emptyWhatsApp, handleWhatsApp, withWhatsApp } from "./whatsapp";
import { answerTap, downloadFile, editMessage, escapeHtml, getUpdates, sendMessage, type TgMessage, type TgTap } from "./telegram";

export const INVITES_PIECE = "schedule-invites";
export const STAFF_PIECE = "telegram-staff";
const WHERE = { piece: `eq.${INVITES_PIECE}`, order: "created_at.asc", limit: "1" };

const readRow = async () => (await db.select<ConnectionRow>("mc_connections", WHERE))[0] as ConnectionRow | undefined;
export const readStore = async (): Promise<Store> => ({ ...emptyStore(), ...((await readRow())?.meta as Partial<Store> | undefined) });

// On globalThis: routes and the engine's clock load this file separately.
const g = globalThis as unknown as { __moncafeInvites?: Map<string, Promise<unknown>>; __moncafeScheduleAt?: number };

/** Reads, changes and saves the store, one caller at a time. Saved even if a later message failed, since earlier ones went out. */
function change<T>(fn: (store: Store) => Promise<T> | T): Promise<T> {
  const run = async () => {
    const row = await readRow();
    const store: Store = { ...emptyStore(), ...(row?.meta as Partial<Store> | undefined) };
    try {
      return await fn(store);
    } finally {
      if (row) await db.update("mc_connections", row.id, { meta: store });
      else await db.insert("mc_connections", { piece: INVITES_PIECE, name: "Schedule invites", secret: "", meta: store });
    }
  };
  // A line per org: one waiting on a slow message doesn't hold up another.
  const lines = (g.__moncafeInvites ??= new Map());
  const org = currentOrg().id;
  const next = (lines.get(org) ?? Promise.resolve()).then(run, run);
  lines.set(org, next.catch(() => {}));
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
  const rows = await db.select<ConnectionRow>("mc_connections", { piece: `eq.${STAFF_PIECE}` });
  const bots = DEMO_STAFF.flatMap((d) => rows.filter((r) => r.meta.plays === d.id).slice(0, 1).map((r) => ({ ...d, secret: r.secret, chat: r.meta.dmChatId ? String(r.meta.dmChatId) : "" })));
  const manager: Ctx["io"]["manager"] = async (chat, html, buttons) => (await sendMessage(c.secret, chat, html, true, buttons)).message_id;
  return {
    knowledge,
    bots: new Map<string, DemoStaffId>(bots.map((b) => [b.name, b.id])),
    now: new Date(),
    chat: from ?? owner,
    boss: from && from !== owner ? Object.keys(chats).find((id) => chats[id].id === from) : undefined,
    chatFor: (outlet) => chats[knowledge.outlets.find((o) => o.name === outlet)?.managerId ?? ""]?.id ?? owner,
    answer: aiConfigured() && followUpOn(knowledge, "staff_answers") ? (q) => answerStaff(q, knowledge) : undefined,
    judge: aiConfigured() && knowledge.team.trim() ? (shift, people) => judgeCover(knowledge.team, shift, people) : undefined,
    io: {
      manager,
      editManager: async (chat, id, html, buttons) => void (await editMessage(c.secret, chat, id, html, buttons).catch((e) => console.warn("[moncafe] message not updated:", e instanceof Error ? e.message : e))),
      group: async (html, buttons) => {
        if (!group) throw new Error("Choose the staff group in Integrations → Telegram.");
        await sendMessage(c.secret, group, html, true, buttons);
      },
      // A bot missing from the group shouldn't stop the demo: the reply still counts, and the owner is told.
      // Real calls (Twilio Voice). MONCAFE_CALL_TO rings one phone for every call in the demo.
      call: async (_name, phone, say) => {
        const r = await placeCall(phone, say);
        return `${r.to}, ${r.status}`;
      },
      // Schedule agent 2's hands-on demo: the bot's private chat with the presenter, who pressed Start there.
      dm: async (name, html, buttons) => {
        const bot = bots.find((b) => b.name === name);
        return bot?.chat ? (await sendMessage(bot.secret, bot.chat, html, true, buttons)).message_id : null;
      },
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
  const knowledge = await getKnowledge();
  await change((store) => saveWeek(store, s, knowledge));
  const c = await telegramConnection("").catch(() => null);
  if (!c) return;
  const { managers } = knowledge;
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
    const both = withWhatsApp(ctx, store, sendToPhone(store));
    for (const j of jobs) await (isCountJob(j) ? runCountJob : isOrderJob(j) ? runOrderJob : runJob)(store, j, both).catch((e) => console.warn("[moncafe] staff reply failed:", e instanceof Error ? e.message : e));
  });
}

/** A button tap: a manager's, or a staff member's answer in the staff group. */
export async function handleTap(c: ConnectionRow, tap: TgTap) {
  const [kind, a, b, d] = (tap.data ?? "").split(":");
  const chat = String(tap.message?.chat.id ?? "");
  const staff = kind === "rsvp" || kind === "ans" || kind === "take" || kind === "skip" || kind === "eta";
  if (!staff && !["invite", "cover", "off", "trade", "order", "fill", "inv"].includes(kind)) return;
  touch();
  const allowed = staff ? chat === String(c.meta.staffChatId) : chat === String(c.meta.defaultChatId) || Object.values(managerChats(c)).some((m) => m.id === chat);
  let notice = "Only the manager can do this.";
  if (tap.message && allowed) {
    try {
      if (staff) {
        const ctx = await context();
        const r = await change((store) => {
          const both = withWhatsApp(ctx, store, sendToPhone(store), "telegram");
          if (kind === "skip") return staffSkip(store, a, Number(b), d, tap.from.id, both);
          if (kind === "eta") return staffLate(store, a, b, Number(d), tap.from.id, both);
          return kind === "take" ? staffTake(store, a, tap.from.id, both) : staffTap(store, kind, a, Number(b), d === "y", tap.from.id, both);
        });
        notice = r.notice;
        if (r.line) await editMessage(c.secret, chat, tap.message.message_id, `${escapeHtml(tap.message.text ?? "")}\n\n${r.line}`).catch(() => {});
      } else {
        const ctx = await context(chat);
        notice = await change((store) => {
          const both = withWhatsApp(ctx, store, sendToPhone(store));
          // Hands-on demo: the manager who taps Invite staff is the one who hears how it goes.
          if (kind === "invite" && store.handsOn?.week === a) store.handsOn.chat = chat;
          if (kind === "fill") return fillShift(store, a, b, both);
          if (kind === "inv" && a === "setup") return saveStockSetup(store, both);
          if (kind === "inv") return decideInventory(store, a, b, both);
          return kind === "invite" ? inviteStaff(store, a, both) : kind === "order" ? decideOrder(store, a, b, both) : kind === "off" ? decideDayOff(store, a, b === "y", both) : kind === "trade" ? decideTrade(store, a, b === "y", both) : chooseCover(store, a, b, both);
        });
        // The notice on a tap disappears, so what happened to the invites stays in the chat too.
        // Only when it sent something: "already invited" stays a pop-up, not another message.
        if (kind === "invite" && !notice.includes("already been invited")) await ctx.io.manager(chat, escapeHtml(notice));
      }
    } catch (e) {
      notice = e instanceof Error ? e.message : String(e);
      if (!staff) await sendMessage(c.secret, chat, `⚠️ ${notice}`).catch(() => {});
    }
  }
  await answerTap(c.secret, tap.id, notice);
}

/** Whether the Inventory agent is waiting on this chat for the stock list (files and photos are then for it). */
export const stockSetupWaiting = async (chat: string) => stockSetupOpen(await readStore(), chat);

/**
 * What a manager sends while the Inventory agent waits for the stock list: read (Gemini, outside the store lock, it
 * takes seconds), then added to the list and the list sent back. False: nothing is waiting on this chat.
 */
export async function takeStockSetup(chat: string, input: SetupInput): Promise<boolean> {
  const before = await readStore();
  if (!stockSetupOpen(before, chat)) return false;
  touch();
  const ctx = await context(chat);
  if (input.file || input.rows) await ctx.io.manager(chat, `📖 Reading ${input.file && !/pdf/i.test(input.file.mimeType) ? "the photo" : "it"}…`).catch(() => 0);
  const read = await readSetupInput(input, before.stockSetup!.items).catch((e) => (e instanceof Error ? e : new Error(String(e))));
  await change((store) => applySetupInput(store, chat, input, read, withWhatsApp(ctx, store, sendToPhone(store))));
  return true;
}

/** "Summary": the last invite round's summary again, in this chat. */
async function summaryNow(store: Store, ctx: Ctx) {
  const week = store.latest;
  if (!week || !(await inviteSummary(store, week, ctx, ctx.chat))) await ctx.io.manager(ctx.chat, "Nobody has been sent this week's shifts yet. Tap Invite staff first.");
}

/** "Tessa is sick Tuesday", "Swap Tessa on Wednesday", "Who hasn't clocked in?", "Any time off?". False: it's something else, for the other agents. */
export async function handleManagerMessage(m: TgMessage, text: string): Promise<boolean> {
  // The Inventory agent asked this manager for the stock list: what they say goes to it.
  if (await takeStockSetup(String(m.chat.id), { text, voice: !m.text && !!m.transcript })) return true;
  const says = parseManager(text, new Date());
  if (!says) return false;
  touch();
  const ctx = await context(String(m.chat.id));
  if (says.do === "stock") {
    await startStockCheck(ctx);
    return true;
  }
  await change((store) => {
    const both = withWhatsApp(ctx, store, sendToPhone(store));
    if (says.do === "summary") return summaryNow(store, both);
    if (says.do === "late") return simulateLate(store, says.who, both);
    return says.do === "sick" ? sickCall(store, says, both) : says.do === "swap" ? swapShift(store, says, both) : says.do === "clock" ? clockReport(store, both) : says.do === "checklist" ? openingNow(store, both) : askTimeOff(store, both);
  });
  return true;
}

/**
 * "Stock check" from a manager: starts a run of the Auto ordering flow now, the same run its 10 AM schedule starts,
 * so the agent page shows it node by node. Loaded here, not at the top: the engine imports this file.
 */
async function startStockCheck(ctx: Ctx) {
  await ctx.io.manager(ctx.chat, STOCK_STARTED);
  void startStockRun();
}
export const STOCK_STARTED = "☀️ Starting the stock count. Staff on shift get asked now, and you'll get the order check to approve.";
/** Not awaited by callers inside change(): the run's own steps wait for the store. */
export async function startStockRun() {
  try {
    const [{ skillFlow }, { runFlow }] = await Promise.all([import("./agents"), import("./engine")]);
    const flow = await skillFlow("auto-ordering");
    if (!flow) throw new Error("The Inventory agent isn't set up.");
    await runFlow(flow, "telegram", { firedAt: new Date().toISOString(), from: "manager" });
  } catch (e) {
    console.warn("[moncafe] stock check failed:", e instanceof Error ? e.message : e);
  }
}

/** One node of the Auto ordering flow (server/ordering), run against the Schedule agent's store. */
export async function orderingNow(key: string, input: Record<string, unknown>, gate: Gate, src?: Source): Promise<StepResult> {
  touch();
  const ctx = await context();
  if (key === SETUP_STEP) return change((store) => stockSetupStep(input, store, withWhatsApp(ctx, store, sendToPhone(store)), gate));
  return change((store) => (INVENTORY_STEPS.includes(key) ? inventoryStep(key, input, store, withWhatsApp(ctx, store, sendToPhone(store)), gate) : orderingStep(key, input, store, withWhatsApp(ctx, store, sendToPhone(store)), gate, src)));
}

/** Whether a paused node of the Auto ordering flow can go on. Only reads, so the clock can ask on every tick. */
export async function orderingWaitOver(key: string, input: Record<string, unknown>, since: number): Promise<boolean> {
  if (key === SETUP_STEP) return stockSetupWaitOver(input, await readStore(), Date.now(), since);
  if (INVENTORY_STEPS.includes(key)) return inventoryWaitOver(key, input, await readStore(), Date.now(), since);
  const kind = fileKindOf(key, input);
  return waitOver(key, input, await readStore(), Date.now(), since, kind && (await readFile(kind)), kind === "staff" ? await getKnowledge() : undefined);
}

/**
 * A file or Google Sheet link for the Auto ordering agent, from the KoreFi chat or Telegram. `kind`: what it is; left
 * out, what the agent last asked for. Checked, then kept: a paused run that waits for it carries on at the next tick.
 * Throws a FileError (shown to the owner) if it can't be used.
 */
export async function receiveFile(f: { kind?: FileKind; name: string; bytes?: Uint8Array; sheetUrl?: string; from: "chat" | "telegram" }): Promise<{ kind: FileKind; summary: string; started: number }> {
  const store = await readStore();
  const rows = f.sheetUrl ? await rowsFromSheet(f.sheetUrl) : rowsFromFile(f.bytes ?? new Uint8Array(), f.name);
  const knowledge = await getKnowledge();
  // Nobody asked: an agent that starts on a new file may want it. Its columns say which kind it is.
  const kind = f.kind ?? store.fileAsk?.kind ?? ((await wantsFiles()) ? guessKind(rows, knowledge) : undefined);
  if (!kind) throw new FileError("No agent is waiting for a file right now.");
  const { file, summary } = await keepFile({ kind, name: f.name, from: f.from, rows, sheetUrl: f.sheetUrl }, (r) => checkFile(kind, r, new Date(), knowledge));
  touch();
  const started = await fileArrived(file, summary);
  // Asked in Telegram too: say it came, so the owner doesn't send it twice.
  if (f.from === "chat" && store.fileAsk?.kind === kind) {
    const c = await telegramConnection("").catch(() => null);
    const owner = c?.meta.defaultChatId;
    if (c && owner) await sendMessage(c.secret, String(owner), `✅ Got ${KIND_NAME[kind]} from the KoreFi chat (${escapeHtml(f.name)}): ${escapeHtml(summary)}. The run carries on.`, true).catch(() => {});
  }
  return { kind, summary, started };
}

/** The kind whose columns the rows have (staff list, shifts, order list); a FileError if none fits. */
function guessKind(rows: Parameters<typeof checkFile>[1], knowledge: Awaited<ReturnType<typeof getKnowledge>>): FileKind {
  for (const k of ["staff", "shifts", "order-list"] as FileKind[]) {
    try {
      checkFile(k, rows, new Date(), knowledge);
      return k;
    } catch {
      // not this kind
    }
  }
  throw new FileError("I couldn't tell what that file is. Send a staff list, today's shifts or an order list.");
}

/** Whether the Auto ordering agent is waiting for a file (a Telegram document or Sheet link is then for it). */
export const fileAsked = async () => (await readStore()).fileAsk?.kind;

/** What the owner can do from KoreFi. The same steps as the buttons in Telegram, so both stay in step. */
/** `build`: runs the Schedule agent (server/scheduleRun); the rest change a week that's there. */
export type ScheduleAction = { week: string } & ({ do: "build" } | { do: "invite" } | { do: "out"; shift: ShiftRef } | { do: "take"; shift: ShiftRef; name: string });
export async function fromKoreFi(a: Exclude<ScheduleAction, { do: "build" }>): Promise<string> {
  touch();
  const ctx = await context();
  return change((store) => {
    const both = withWhatsApp(ctx, store, sendToPhone(store));
    return a.do === "invite" ? inviteStaff(store, a.week, both) : a.do === "out" ? markOut(store, a.week, a.shift, both) : takeShift(store, a.week, a.shift, a.name, both);
  });
}

/** What a manager does from the phone app: the same steps, at their own outlets only. `outlets` empty: every outlet. */
export async function fromPhone(a: Exclude<ManagerShiftAction, { do: "build" }>, outlets: string[]): Promise<string> {
  touch();
  const ctx: Ctx = { ...(await context()), outlets: outlets.length ? outlets : undefined };
  return change((store) => managerDoes(store, a, withWhatsApp(ctx, store, sendToPhone(store))));
}
/** KoreFi can message staff: a manager's chat and the staff group are chosen. */
export async function canMessage(): Promise<boolean> {
  const c = await telegramConnection("").catch(() => null);
  return !!(c?.meta.defaultChatId && c.meta.staffChatId);
}

export const playedBy = async () => {
  const rows = await db.select<ConnectionRow>("mc_connections", { piece: `eq.${STAFF_PIECE}` });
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
  const text = m.text ?? m.transcript;
  if (!text || !m.from || m.from.is_bot) return;
  const user = m.from.id;
  const says = parseStaff(text, new Date());
  // Someone asked for a stock count or a delivery check: their reply ("whole milk 6", "all here") is for the Ordering agent.
  const before = await readStore();
  const name = memberName(before, user);
  const pending = !!name && pendingReply(before, name, new Date());
  if (!says && !pending && !(name && (waitingOn(before, name) || countingNow(before, name)))) return;
  touch();
  const ctx = await context();
  await change(async (store) => {
    const both = withWhatsApp(ctx, store, sendToPhone(store), "telegram");
    if (name && (await inventorySays(store, name, text, both, { voice: !m.text && !!m.transcript }))) return;
    if (name && (await orderingSays(store, name, text, both))) return;
    // They have a question open (their shifts, a cover ask): read what they wrote in their own words first.
    if (name && (await staffReply(store, name, text, both).catch((e) => void console.warn("[moncafe] staff reply not read:", e instanceof Error ? e.message : e)))) return;
    if (says) await staffSays(store, user, says, both);
  });
}

/** New WhatsApp and Sendblue messages, read on every tick. A channel without its settings is skipped. */
export async function pollPhones() {
  const channels = [
    ...(whatsappConfigured() ? [pollPhone("WhatsApp", inboundWhatsApp)] : []),
    // Only the demo's is read. Another restaurant's number may be one its customers text, and the schedule agent would
    // answer them.
    ...(isDemoOrg() && (await sendblueNumber()) ? [pollPhone("Sendblue", inboundSendblue)] : []),
  ];
  // One failing doesn't stop the other.
  for (const r of await Promise.allSettled(channels)) if (r.status === "rejected") throw r.reason;
}

async function pollPhone(channel: "WhatsApp" | "Sendblue", inbound: () => Promise<{ sid: string; phone: number; text: string; at: number }[]>) {
  const messages = await inbound();
  const key = channel === "Sendblue" ? "sbSince" : "since";
  const before = (await readStore()).wa;
  // The first time, only the last few minutes: older messages were never meant for the agent.
  const since = before?.[key] ?? Date.now() - 10 * 60_000;
  const fresh = messages.filter((m) => m.at >= since && !before?.seen.includes(m.sid));
  if (!fresh.length && before?.[key]) return;
  const ctx = fresh.length ? await context() : null;
  if (fresh.length) touch();
  await change(async (store) => {
    const wa = (store.wa ??= emptyWhatsApp());
    wa[key] ??= since;
    for (const m of fresh.filter((x) => !wa.seen.includes(x.sid))) {
      // Marked first: a message that fails isn't answered again and again.
      wa.seen = [...wa.seen, m.sid].slice(-80);
      // Answers go back the way the phone last wrote.
      wa.sendblue = (wa.sendblue ?? []).filter((p) => p !== m.phone);
      if (channel === "Sendblue") wa.sendblue.push(m.phone);
      await handleWhatsApp(store, m.phone, m.text, ctx!, sendToPhone(store)).catch((e) => console.warn(`[moncafe] ${channel} message failed:`, e instanceof Error ? e.message : e));
    }
  });
}

// ───────── Schedule agent 2's hands-on demo: the staff bots' private chats ─────────

const staffPolling = new Set<string>();

/**
 * Reads each staff bot's private chat: pressing Start there makes it the chat that bot's invites and cover asks go to
 * (meta.dmChatId), and the presenter's taps on them are that staff member's answers (cover botTap).
 */
export async function pollStaffBots() {
  const rows = await db.select<ConnectionRow>("mc_connections", { piece: `eq.${STAFF_PIECE}` });
  for (const r of rows) {
    const who = DEMO_STAFF.find((d) => d.id === r.meta.plays);
    if (!who || staffPolling.has(r.id)) continue;
    staffPolling.add(r.id);
    try {
      const updates = await getUpdates(r.secret, Number(r.meta.updateOffset ?? 0) || undefined);
      if (!updates.length) continue;
      const meta: Record<string, unknown> = { ...r.meta, updateOffset: updates[updates.length - 1].update_id + 1 };
      const typed: { text: string; voice?: boolean }[] = [];
      for (const u of updates) {
        const m = u.message;
        if (m?.chat.type !== "private") continue;
        meta.dmChatId = String(m.chat.id);
        // Something the presenter wrote or said for them, in the staff member's own words: read after the chat is saved.
        if (m.text && !m.text.startsWith("/") && !m.from?.is_bot) {
          typed.push({ text: m.text });
          continue;
        }
        const media = m.voice ?? m.audio;
        if (media && !m.from?.is_bot) {
          try {
            const file = await downloadFile(r.secret, media.file_id);
            const heard = (await transcribe(file.bytes, media.mime_type || (file.path.endsWith(".oga") || file.path.endsWith(".ogg") ? "audio/ogg" : "audio/mpeg"))).trim();
            if (heard) typed.push({ text: heard, voice: true });
            else await sendMessage(r.secret, m.chat.id, "🎙 I couldn't hear that. Please try again or type it.").catch(() => {});
          } catch (e) {
            await sendMessage(r.secret, m.chat.id, `🎙 I couldn't hear that (${e instanceof Error ? e.message : String(e)}). Please type it.`).catch(() => {});
          }
          continue;
        }
        const name = escapeHtml(who.name.split(" ")[0]);
        await sendMessage(r.secret, m.chat.id, `You're playing <b>${escapeHtml(who.name)}</b> in the Mon' Cafe demo.\n\n${name}'s shifts and cover asks come here. Tap Yes or No for ${name}, or leave them: KoreFi calls whoever doesn't answer.`, true).catch(() => {});
      }
      await db.update("mc_connections", r.id, { meta });
      for (const t of typed) await staffBotSays(r, who.name, t.text, String(meta.dmChatId), t.voice);
      for (const u of updates) if (u.callback_query) await staffBotTap(r, who.name, u.callback_query).catch((e) => console.warn("[moncafe] staff bot tap failed:", e instanceof Error ? e.message : e));
    } catch (e) {
      console.warn(`[moncafe] ${who.name}'s bot poll failed:`, e instanceof Error ? e.message : e);
    } finally {
      staffPolling.delete(r.id);
    }
  }
}

/** Words typed in a staff bot's private chat: read as that person's reply. If it isn't about their shifts, the bot says what it's for. */
async function staffBotSays(r: ConnectionRow, name: string, text: string, chat: string, voice?: boolean) {
  touch();
  const ctx = await context();
  // Their stock count first (voice or text), answered in this chat.
  const dmReply = async (html: string) => void (await sendMessage(r.secret, chat, html, true));
  const done = await change(async (store) => {
    const both = withWhatsApp(ctx, store, sendToPhone(store));
    if (await inventorySays(store, name, text, both, { voice, reply: dmReply }).catch((e) => (console.warn("[moncafe] count not read:", e instanceof Error ? e.message : e), false))) return true;
    return staffReply(store, name, text, both).catch((e) => (console.warn("[moncafe] staff reply not read:", e instanceof Error ? e.message : e), false));
  });
  if (!done) await sendMessage(r.secret, chat, `Tap Yes or No on ${name.split(" ")[0]}'s shifts, or write what ${name.split(" ")[0]} would say, like “I can't do Tuesday, but Thursday is fine”.`).catch(() => {});
}

async function staffBotTap(r: ConnectionRow, name: string, tap: TgTap) {
  if (!tap.message) return void (await answerTap(r.secret, tap.id, "That message is too old."));
  touch();
  const ctx = await context();
  const res = await change((store) => botTap(store, name, tap.data ?? "", withWhatsApp(ctx, store, sendToPhone(store))));
  if (res.line || res.buttons) await editMessage(r.secret, tap.message.chat.id, tap.message.message_id, `${escapeHtml(tap.message.text ?? "")}${res.line ? `\n\n${res.line}` : ""}`, res.buttons ?? []).catch(() => {});
  await answerTap(r.secret, tap.id, res.notice);
}
