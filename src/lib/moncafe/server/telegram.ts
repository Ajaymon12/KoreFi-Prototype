// Telegram Bot API, the calls the engine needs. https://core.telegram.org/bots/api
// The token never leaves the server; errors are reworded so they never echo it.

import { apiFetch } from "./apiCalls";

export type TgUser = { id: number; is_bot: boolean; first_name: string; username?: string };
export type TgChat = { id: number; type: string; title?: string; first_name?: string; last_name?: string; username?: string };
export type TgVoice = { file_id: string; file_unique_id: string; duration: number; mime_type?: string; file_size?: number };
/** `transcript`: a voice note's words, added by the engine once (scheduler) so a flow doesn't transcribe it again. */
export type TgMessage = { message_id: number; date: number; chat: TgChat; from?: TgUser; text?: string; caption?: string; voice?: TgVoice; audio?: TgVoice & { title?: string }; document?: TgDocument; /** Sizes of one photo, smallest first. */ photo?: { file_id: string; width: number; height: number; file_size?: number }[]; transcript?: string };
/** A file sent to the bot (the Auto ordering agent's shifts or order list). */
export type TgDocument = { file_id: string; file_name?: string; mime_type?: string; file_size?: number };
/** A tap on a message's button. */
export type TgTap = { id: string; from: TgUser; data?: string; message?: TgMessage };
export type TgUpdate = { update_id: number; message?: TgMessage; edited_message?: TgMessage; channel_post?: TgMessage; callback_query?: TgTap };
/** `data` comes back when it's tapped (64 bytes at most). */
export type Button = { text: string; data: string };

export class TelegramError extends Error {}

/** Names for the API monitor. */
const OPS: Record<string, string> = { getMe: "Check the bot", sendMessage: "Send a message", editMessageText: "Edit a message", answerCallbackQuery: "Answer a button", getUpdates: "Check for messages", getFile: "Find a file", sendChatAction: "Show typing" };

async function call<T>(token: string, method: string, body?: Record<string, unknown>): Promise<T> {
  let res: Response;
  try {
    res = await apiFetch({ service: "telegram", op: OPS[method] ?? method, routine: method === "getUpdates" }, `https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body ?? {}),
      cache: "no-store",
    });
  } catch {
    throw new TelegramError("Couldn't reach Telegram. Check your internet connection.");
  }
  const data = (await res.json().catch(() => null)) as { ok: boolean; result?: T; description?: string } | null;
  if (!data?.ok) {
    if (res.status === 401 || res.status === 404) throw new TelegramError("Telegram didn't accept that bot token. Copy it again from @BotFather.");
    if (res.status === 409) throw new TelegramError("This bot has a webhook set, so it can't be polled. Remove the webhook or use another bot.");
    throw new TelegramError(`Telegram: ${data?.description ?? `error ${res.status}`}`);
  }
  return data.result as T;
}

/** A bot token looks like 123456789:AA…; checked before any network call. */
export const looksLikeToken = (t: string) => /^\d{5,}:[A-Za-z0-9_-]{30,}$/.test(t.trim());

export const getMe = (token: string) => call<TgUser>(token, "getMe");

/** Escapes text going into an HTML message (outlet names like "79th & Cicero" would break Telegram's parser). */
export const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const stripTags = (s: string) => s.replace(/<\/?(b|strong|i|em|u|s|code|pre|a)(\s[^>]*)?>/gi, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

const keyboard = (buttons: Button[][]) => ({ inline_keyboard: buttons.map((row) => row.map((b) => ({ text: b.text, callback_data: b.data }))) });

/**
 * `html`: Telegram's HTML formatting (<b>, <i>, <u>, <code>, <a>). If Telegram can't parse it, the message goes
 * out as plain text instead of failing the run.
 */
export async function sendMessage(token: string, chatId: string | number, text: string, html = false, buttons?: Button[][]) {
  const reply_markup = buttons && keyboard(buttons);
  if (!html) return call<TgMessage>(token, "sendMessage", { chat_id: chatId, text: text.slice(0, 4096), reply_markup });
  try {
    return await call<TgMessage>(token, "sendMessage", { chat_id: chatId, text: text.slice(0, 4096), parse_mode: "HTML", link_preview_options: { is_disabled: true }, reply_markup });
  } catch (e) {
    if (e instanceof TelegramError && /parse entities|can't parse/i.test(e.message)) return call<TgMessage>(token, "sendMessage", { chat_id: chatId, text: stripTags(text).slice(0, 4096), reply_markup });
    throw e;
  }
}

/** Replaces a message's text, and its buttons (none given: they go). */
export const editMessage = (token: string, chatId: string | number, messageId: number, html: string, buttons: Button[][] = []) =>
  call<TgMessage>(token, "editMessageText", { chat_id: chatId, message_id: messageId, text: html.slice(0, 4096), parse_mode: "HTML", reply_markup: keyboard(buttons) });

/** Ends a tap's spinner with a short notice. Taps expire, so a late answer is ignored. */
export const answerTap = (token: string, id: string, text: string) => call<boolean>(token, "answerCallbackQuery", { callback_query_id: id, text: text.slice(0, 200) }).catch(() => false);

/** Long-poll for new messages. `offset` is the last seen update_id + 1, so each update is read once. */
export const getUpdates = (token: string, offset?: number, timeout = 0) =>
  call<TgUpdate[]>(token, "getUpdates", { offset, timeout, allowed_updates: ["message", "channel_post", "callback_query"] });

/** Downloads a file the bot received (a voice note), up to Telegram's 20 MB bot limit. */
export async function downloadFile(token: string, fileId: string): Promise<{ bytes: Buffer; path: string }> {
  const f = await call<{ file_path?: string; file_size?: number }>(token, "getFile", { file_id: fileId });
  if (!f.file_path) throw new TelegramError("Telegram didn't return that file (it may be over 20 MB).");
  const res = await apiFetch({ service: "telegram", op: "Download a file" }, `https://api.telegram.org/file/bot${token}/${f.file_path}`, { cache: "no-store" });
  if (!res.ok) throw new TelegramError(`Couldn't download that file (${res.status}).`);
  return { bytes: Buffer.from(await res.arrayBuffer()), path: f.file_path };
}

/** Shows "typing…" in the chat while a flow works on a reply. */
export const sendChatAction = (token: string, chatId: string | number, action: "typing" | "record_voice" = "typing") => call<boolean>(token, "sendChatAction", { chat_id: chatId, action }).catch(() => false);

export const chatTitle = (c: TgChat) => c.title ?? ([c.first_name, c.last_name].filter(Boolean).join(" ") || (c.username ? `@${c.username}` : String(c.id)));
