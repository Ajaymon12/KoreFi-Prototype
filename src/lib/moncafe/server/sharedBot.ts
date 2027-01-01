// KoreFi's own Telegram bot (KOREFI_BOT_TOKEN), so a restaurant connects with one tap instead of making a bot. Server only.
//
// Setup makes a one-time link, t.me/<bot>?start=<code>. Pressing Start sends the code from their chat, which is how
// KoreFi knows the chat is theirs. The result is a telegram-bot connection of that org (meta.shared) that only sends:
// every restaurant's messages to this bot arrive in one queue, so nothing but these codes is ever acted on.
import { randomBytes } from "node:crypto";
import { db, everyOrg } from "./db";
import { currentOrg, withOrg } from "./org";
import { orgById } from "./orgs";
import { LINK_PIECE } from "./people";
import { chatTitle, escapeHtml, getMe, getUpdates, sendMessage, type TgMessage } from "./telegram";

const LASTS = 30 * 60_000;
const token = () => process.env.KOREFI_BOT_TOKEN?.trim() || null;
export const sharedBotOn = () => !!token();

let me: { token: string; bot: ReturnType<typeof getMe> } | null = null;
function bot(t: string) {
  if (me?.token !== t) {
    const mine = { token: t, bot: getMe(t) };
    me = mine;
    // A failed check isn't kept.
    mine.bot.catch(() => void (me === mine && (me = null)));
  }
  return me!.bot;
}

type Link = { id: string; org: string; name: string; meta: { until: number } };

/** A link for this restaurant: the one it has while that lasts, so a reload doesn't break one already opened. Null: KoreFi has no bot on this site. */
export async function connectLink(): Promise<string | null> {
  const t = token();
  if (!t) return null;
  const { username } = await bot(t);
  const url = (c: string) => `https://t.me/${username}?start=${c}`;
  const links = await db.select<Link>("mc_connections", { piece: `eq.${LINK_PIECE}` });
  const good = links.find((l) => l.meta.until > Date.now() + LASTS / 2);
  if (good) return url(good.name);
  for (const l of links) if (l.meta.until < Date.now()) await db.remove("mc_connections", l.id);
  const code = randomBytes(18).toString("base64url");
  await db.insert("mc_connections", { piece: LINK_PIECE, name: code, secret: "", meta: { until: Date.now() + LASTS } });
  return url(code);
}

let reading: Promise<void> | null = null;
/** Reads the bot's queue once and connects whoever pressed Start, whichever restaurant they're from. */
export const readStarts = () => (reading ??= read().finally(() => (reading = null)));

async function read() {
  const t = token();
  if (!t) return;
  const updates = await getUpdates(t);
  if (!updates.length) return;
  for (const { message: m } of updates) {
    const code = m?.chat.type === "private" ? /^\/start ([\w-]{24})$/.exec(m.text ?? "")?.[1] : undefined;
    if (m && code) await start(t, m, code).catch((e) => console.warn("[setup] Telegram start failed:", e instanceof Error ? e.message : e));
  }
  // Telegram drops them once the next one is asked for. After, not before: a crash half way reads them again.
  await getUpdates(t, updates[updates.length - 1].update_id + 1);
}

async function start(t: string, m: TgMessage, code: string) {
  const [link] = await everyOrg.select<Link>("mc_connections", { piece: `eq.${LINK_PIECE}`, name: `eq.${code}` });
  const org = link && link.meta.until > Date.now() ? await orgById(link.org) : null;
  if (!org) return void (await sendMessage(t, m.chat.id, "That link has been used or has expired. Go back to KoreFi and open Telegram from there again."));
  await withOrg(org, async () => {
    // Taken in one go, so a code works once even if two readers see it.
    if (!(await db.updateWhere("mc_connections", { id: `eq.${link.id}`, name: `eq.${code}` }, { name: "used" })).length) return;
    const b = await bot(t);
    const values = { name: `@${b.username}`, secret: t, meta: { shared: true, botId: b.id, username: b.username, defaultChatId: String(m.chat.id), defaultChatTitle: chatTitle(m.chat) } };
    const [old] = await db.select<{ id: string }>("mc_connections", { select: "id", piece: "eq.telegram-bot", "meta->>shared": "eq.true", limit: "1" });
    if (old) await db.update("mc_connections", old.id, values);
    else await db.insert("mc_connections", { piece: "telegram-bot", ...values });
    for (const l of await db.select<Link>("mc_connections", { select: "id", piece: `eq.${LINK_PIECE}` })) await db.remove("mc_connections", l.id);
    await sendMessage(t, m.chat.id, `✅ <b>${escapeHtml(currentOrg().name)}</b> is connected to KoreFi. Go back to KoreFi to finish setting up. Your agents will message you here.`, true);
  });
}
