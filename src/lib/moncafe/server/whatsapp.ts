// The Schedule agent on people's own phones (WhatsApp, or Sendblue: server/phone): everyone gets private messages, there's no group. It sits on top of server/cover
// without changing its rules. A WhatsApp person is a staff member whose id is their phone number, and buttons become
// "Reply 3 for Yes". Takes its own `send`, so it can be tested without Twilio.
//
//   "I'm Nina Cruz" → that phone is Nina.   "manager" → that phone is the manager ("invite" sends the week out).
// One phone can be both: every choice has its own number.

import { askTimeOff, chooseCover, clockReport, decideDayOff, decideTrade, fillShift, inviteStaff, inviteSummary, memberName, simulateLate, staffLate, openingNow, sickCall, staffReply, staffSays, staffSkip, staffTake, staffTap, swapShift, type Ctx, type Store } from "./cover";
import { currentOrg } from "./org";
import { decideOrder, orderingSays } from "./ordering";
import { inventorySays } from "./inventory";
import { parseManager, parseStaff } from "./phrases";
import type { Button } from "./telegram";
import type { ChatTurn } from "./agent";

/** `ids`: phones that have written. `sendblue`: the ones that wrote there; `sbSince`: when its messages started being read. `buttons`: what each number means, per phone. */
export type WhatsApp = { ids: number[]; manager?: number; buttons: Record<string, Record<string, string>>; next: number; since?: number; seen: string[]; sendblue?: number[]; sbSince?: number };
export const emptyWhatsApp = (): WhatsApp => ({ ids: [], buttons: {}, next: 1, seen: [] });
export type Send = (phone: number, body: string) => Promise<unknown>;

export const toWhatsApp = (html: string) =>
  html
    .replace(/<a [^>]*>(.*?)<\/a>/g, "*$1*")
    .replace(/<\/?b>/g, "*")
    .replace(/<\/?i>/g, "_")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

const LINK = /<a href="tg:\/\/user\?id=(\d+)">(.*?)<\/a>/g;

function withNumbers(wa: WhatsApp, phone: number, html: string, buttons?: Button[][]) {
  if (!buttons?.length) return toWhatsApp(html);
  const mine = (wa.buttons[phone] ??= {});
  const lines = buttons.flat().map((b) => {
    const n = wa.next;
    wa.next = n >= 99 ? 1 : n + 1;
    mine[n] = b.data;
    return `Reply *${n}* for “${b.text}”`;
  });
  return `${toWhatsApp(html)}\n\n${lines.join("\n")}`;
}

/**
 * The same `ctx`, also reaching WhatsApp. `from`: who this answers — a WhatsApp phone, or "telegram"; unset when it
 * starts by itself. A message for someone on WhatsApp goes to them privately. The Telegram group still gets what's
 * for bots or Telegram people.
 */
export function withWhatsApp(ctx: Ctx, store: Store, send: Send, from?: number | "telegram"): Ctx {
  const wa = store.wa;
  if (!wa?.ids.length) return ctx;
  const base = ctx.io;
  const post = async (phone: number, html: string, buttons?: Button[][]) => {
    try {
      await send(phone, withNumbers(wa, phone, html, buttons));
    } catch (e) {
      // The rest still goes out. Most likely they haven't written in 24 hours, or the trial's messages ran out.
      await base.manager(ctx.chat, `⚠️ A message to a phone wasn't sent. ${e instanceof Error ? e.message : String(e)}`).catch(() => {});
    }
  };
  return {
    ...ctx,
    io: {
      ...base,
      manager: async (chat, html, buttons) => {
        const id = await base.manager(chat, html, buttons);
        if (wa.manager) await post(wa.manager, html, buttons);
        return id;
      },
      group: async (html, buttons) => {
        const tagged = [...html.matchAll(LINK)].map((m) => Number(m[1]));
        const theirs = [...new Set(tagged.filter((id) => wa.ids.includes(id)))];
        // Names in bold are bots, or people who aren't tagged: they read the group.
        const names = html.includes("<b>");
        const untagged = !tagged.length && !names;
        const to = theirs.length ? theirs : !untagged ? [] : typeof from === "number" ? [from] : from === "telegram" ? [] : wa.ids.filter((id) => Object.values(store.members).includes(id));
        for (const phone of to) await post(phone, html, buttons);
        const inGroup = untagged ? typeof from !== "number" : names || tagged.some((id) => !wa.ids.includes(id));
        if (inGroup) await base.group(html.replace(LINK, (all, id, name) => (wa.ids.includes(Number(id)) ? `<b>${name}</b>` : all)), buttons);
      },
    },
  };
}

const HELP = "I'm the KoreFi schedule agent.\n\nStaff: write “I'm” and your name from the schedule, like “I'm Nina Cruz”. You can also ask things like “How do we make a matcha latte?”\nManager: write “manager”.";

/** One message from a WhatsApp phone. */
export async function handleWhatsApp(store: Store, phone: number, text: string, base: Ctx, send: Send): Promise<void> {
  const t = text.trim();
  // Twilio's own "join <code>".
  if (!t || /^join\s/i.test(t)) return;
  const wa = (store.wa ??= emptyWhatsApp());
  if (!wa.ids.includes(phone)) wa.ids.push(phone);
  const ctx = withWhatsApp(base, store, send, phone);
  const reply = async (html: string) => void (await send(phone, toWhatsApp(html)));
  const boss = wa.manager === phone;

  if (/^manager$/i.test(t)) {
    if (wa.manager && !boss) return reply("Someone else is already the manager.");
    wa.manager = phone;
    return reply("👍 You'll get the manager's messages here.\n\nWrite “invite” to send staff their shifts, or things like “Tessa is sick Tuesday”, “Who hasn't clocked in?”, “Send the opening checklist” and “Stock check”.\n\nOr ask KoreFi anything, like “Which outlet had the most chargebacks last week?”");
  }

  if (/^\d{1,2}$/.test(t)) {
    const data = wa.buttons[phone]?.[Number(t)];
    if (!data) return reply("That number doesn't match a question I asked.");
    const [kind, a, b, d] = data.split(":");
    if (kind === "take") return reply((await staffTake(store, a, phone, ctx)).notice);
    if (kind === "skip") return reply((await staffSkip(store, a, Number(b), d, phone, ctx)).notice);
    if (kind === "eta") return reply((await staffLate(store, a, b, Number(d), phone, ctx)).notice);
    if (kind === "rsvp" || kind === "ans") return reply((await staffTap(store, kind, a, Number(b), d === "y", phone, ctx)).notice);
    if (!boss) return reply("Only the manager can do this.");
    if (kind === "fill") return reply(await fillShift(store, a, b, ctx));
    return reply(kind === "invite" ? await inviteStaff(store, a, ctx) : kind === "order" ? await decideOrder(store, a, b, ctx) : kind === "off" ? await decideDayOff(store, a, b === "y", ctx) : kind === "trade" ? await decideTrade(store, a, b === "y", ctx) : await chooseCover(store, a, b, ctx));
  }

  if (boss) {
    if (/^invite(?: staff)?$/i.test(t)) return reply(store.latest ? await inviteStaff(store, store.latest, ctx) : "There's no schedule yet. Run the Schedule agent first.");
    const says = parseManager(t, ctx.now);
    if (says?.do === "stock") {
      // A run of the Auto ordering flow. Loaded here: invites imports this file.
      void import("./invites").then((m) => m.startStockRun());
      return reply("☀️ Starting the stock count. Staff on shift get asked now, and you'll get the order check to approve.");
    }
    if (says?.do === "summary") return void (store.latest && (await inviteSummary(store, store.latest, ctx, ctx.chat)) ? 0 : await reply("Nobody has been sent this week's shifts yet. Write “invite” first."));
    if (says?.do === "late") return simulateLate(store, says.who, ctx);
    if (says) return says.do === "sick" ? sickCall(store, says, ctx) : says.do === "swap" ? swapShift(store, says, ctx) : says.do === "clock" ? clockReport(store, ctx) : says.do === "checklist" ? openingNow(store, ctx) : askTimeOff(store, ctx);
  }
  // A reply to a stock count or a delivery check goes to the Ordering agent first.
  const name = memberName(store, phone);
  if (name && (await inventorySays(store, name, t, ctx))) return;
  if (name && (await orderingSays(store, name, t, ctx))) return;
  if (name && (await staffReply(store, name, t, ctx).catch(() => false))) return;
  const says = parseStaff(t, ctx.now);
  // The manager (the owner, in the demo) asks KoreFi anything else, as in the KoreFi chat: chargebacks, sales,
  // costs, or "from now on…", which drafts the flow change, switched off.
  if (boss && (!says || says.do === "ask") && (await askKoreFi(phone, t, reply))) return;
  if (says) return staffSays(store, phone, says, ctx);
  return reply(HELP);
}

/** The last few turns per phone, so a follow-up ("and last month?") makes sense. Kept in memory: a restart forgets. */
const talk = new Map<string, ChatTurn[]>();

/** One question to the KoreFi chat agent, answered on WhatsApp. False when the AI isn't set up. */
async function askKoreFi(phone: number, text: string, reply: (html: string) => Promise<void>): Promise<boolean> {
  const { aiConfigured } = await import("./ai");
  if (!aiConfigured()) return false;
  // Loaded here, as invites is: agent's imports lead back to this file.
  const { chatAgent } = await import("./agent");
  const line = `${currentOrg().id}|${phone}`;
  const history = talk.get(line) ?? [];
  try {
    const r = await chatAgent(text, history);
    const flow = r.flow ? `\n\n📝 ${r.flow.on ? "Updated" : "Saved as a draft, switched off"}: *${r.flow.name}* (${r.flow.runs}). ${r.flow.on ? "" : "Turn it on in KoreFi → Agents when it looks right."}` : "";
    const choices = r.choices?.length ? `\n\n${r.choices.map((c) => `• ${c}`).join("\n")}` : "";
    const saved = r.remembered?.length ? `\n\n🧠 Saved: ${r.remembered.map((f) => f.text).join(" · ")}` : "";
    talk.set(line, [...history, { role: "user" as const, text }, { role: "assistant" as const, text: r.text }].slice(-8));
    await reply(`${escapeHtml(mdToWhatsApp(r.text))}${flow.trim() ? escapeHtml(flow) : ""}${escapeHtml(saved)}${escapeHtml(choices)}`);
  } catch (e) {
    console.warn("[moncafe] WhatsApp question not answered:", e instanceof Error ? e.message : e);
    await reply("Sorry, I couldn't answer that just now. Try again in a minute.");
  }
  return true;
}

/** The chat writes **bold**; WhatsApp bolds with *one star*. Headings and bullets become plain lines. */
const mdToWhatsApp = (s: string) =>
  s
    .replace(/\*\*(.+?)\*\*/g, "*$1*")
    .replace(/^#+\s*/gm, "")
    .replace(/^\s*[-*]\s+/gm, "• ");

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
