import { apiFetch } from "./apiCalls";
import { db, everyOrg } from "./db";
import { currentOrg, isDemoOrg, restaurantName } from "./org";

// Sendblue (iMessage, falling back to SMS). Server only. https://docs.sendblue.com
// The demo's account is SENDBLUE_* in .env.local. Every other restaurant connects its own in setup: one mc_connections
// row (piece "sendblue"), named by its number, holding the secret key.
// Replies are read by polling the message list, like Twilio's, so no public URL is needed. On the free plan the line
// is shared: a phone has to be added as a contact and text the number once before it can be messaged.

export const SENDBLUE_PIECE = "sendblue";
/** A problem with the keys or a number, shown as it is. */
export class SendblueError extends Error {}

type Config = { id: string; secret: string; from: string };
type Row = { id: string; name: string; secret: string; meta: { keyId: string } };
const row = async () => (await db.select<Row>("mc_connections", { piece: `eq.${SENDBLUE_PIECE}`, order: "created_at.asc", limit: "1" }))[0] as Row | undefined;

async function config(): Promise<Config | null> {
  if (!isDemoOrg()) {
    const r = await row();
    return r ? { id: r.meta.keyId, secret: r.secret, from: r.name } : null;
  }
  const { SENDBLUE_API_KEY_ID: id, SENDBLUE_API_SECRET_KEY: secret, SENDBLUE_FROM_NUMBER: from } = process.env;
  // One number, KoreFi's: see twilio.
  return id && secret && from ? { id, secret, from } : null;
}
/** The number messages go out from, or null when Sendblue isn't connected. */
export const sendblueNumber = async () => (await config())?.from ?? null;

/** The phone of whoever connected their own Sendblue. The demo's manager writes in to be known instead. */
export const sendbluePhone = async () => (isDemoOrg() ? undefined : Number(((await row())?.meta as { phone?: string } | undefined)?.phone?.replace(/\D/g, "")) || undefined);

async function call<T>(c: Config, path: string, body?: Record<string, string>): Promise<T> {
  const res = await apiFetch({ service: "sendblue", op: body ? "Send a text" : "Check for replies", routine: !body }, `https://api.sendblue.com/api/${path}`, {
    method: body ? "POST" : "GET",
    headers: { "sb-api-key-id": c.id, "sb-api-secret-key": c.secret, ...(body && { "Content-Type": "application/json" }) },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as T & { status?: string; message?: string; error_message?: string };
  if (res.status === 401 || res.status === 403) throw new SendblueError("Sendblue didn't accept those keys. Copy both again from your Sendblue dashboard.");
  // A message it won't send can still come back as 200.
  if (!res.ok || data.status === "ERROR") throw new SendblueError(`Sendblue: ${data.error_message || data.message || res.status}`);
  return data;
}

/** iMessage has no *bold* or _italic_, so the marks WhatsApp reads would show as typed. */
export const plainText = (s: string) => s.replace(/\*([^*\n]+)\*/g, "$1").replace(/(^|[\s(])_([^_\n]+)_(?=$|[\s).,!?:])/gm, "$1$2");

/** `phone`: digits with the country code. */
export async function sendSendblue(phone: number, body: string) {
  const c = await config();
  if (!c) throw new Error(isDemoOrg() ? "Add the SENDBLUE_ settings to .env.local." : "Text messages aren't set up for this restaurant yet.");
  return send(c, `+${phone}`, body);
}
const send = (c: Config, number: string, body: string) => call(c, "send-message", { number, from_number: c.from, content: plainText(body) });

/** "+1 (312) 555-0183" → "+13125550183". The country code has to be there: a bare 10 digits could be anywhere. */
const phoneOf = (v: unknown, what: string) => {
  const t = String(v ?? "").replace(/[\s().-]/g, "");
  if (!/^\+[1-9]\d{7,14}$/.test(t)) throw new SendblueError(`Write ${what} with its country code, like +13125550183.`);
  return t;
};

/** Connects the restaurant's own Sendblue account. Saved only once Sendblue has taken a test message, which checks the
 *  keys and the number together. Connecting again replaces it. Returns the number. */
export async function connectSendblue(p: { keyId?: unknown; secret?: unknown; from?: unknown; to?: unknown }): Promise<string> {
  if (isDemoOrg()) throw new SendblueError("Mon' Cafe's Sendblue is set on the server.");
  const id = String(p.keyId ?? "").trim();
  const secret = String(p.secret ?? "").trim();
  // Both are sent as headers, which can't carry spaces or odd characters.
  if (!/^[\x21-\x7e]{6,200}$/.test(id) || !/^[\x21-\x7e]{6,200}$/.test(secret)) throw new SendblueError("Paste both keys from your Sendblue dashboard.");
  const from = phoneOf(p.from, "your Sendblue number");
  const to = phoneOf(p.to, "your own phone number");
  if (from === to) throw new SendblueError("Your own phone has to be a different number from the Sendblue one.");
  // One number, one restaurant, like a Telegram bot.
  const taken = await everyOrg.select<{ id: string }>("mc_connections", { select: "id", piece: `eq.${SENDBLUE_PIECE}`, name: `eq.${from}`, org: `neq.${currentOrg().id}`, limit: "1" });
  if (taken.length || from === process.env.SENDBLUE_FROM_NUMBER?.trim()) throw new SendblueError("That number is already connected to another KoreFi restaurant.");
  await send({ id, secret, from }, to, `KoreFi is connected to ${restaurantName()}. Messages from your agents will come from this number.`);
  const values = { name: from, secret, meta: { keyId: id, phone: to } };
  const old = await row();
  if (old) await db.update("mc_connections", old.id, values);
  else await db.insert("mc_connections", { piece: SENDBLUE_PIECE, ...values });
  return from;
}

export type SbMessage = { sid: string; phone: number; text: string; at: number };

/** The latest texts sent to the Sendblue number, oldest first. Voice notes and pictures aren't read yet. */
export async function inboundSendblue(): Promise<SbMessage[]> {
  const c = await config();
  if (!c) return [];
  const to = c.from;
  const query = new URLSearchParams({ is_outbound: "false", sendblue_number: to, limit: "20", order_by: "createdAt", order_direction: "desc" });
  const { data } = await call<{ data?: { message_handle: string; from_number?: string; content?: string; is_outbound?: boolean; group_id?: string; date_sent: string }[] }>(c, `v2/messages?${query}`);
  return (data ?? [])
    .filter((m) => !m.is_outbound && !m.group_id && m.from_number?.startsWith("+"))
    .map((m) => ({ sid: m.message_handle, phone: Number(m.from_number!.slice(1)), text: m.content ?? "", at: Date.parse(m.date_sent) }))
    .reverse();
}
