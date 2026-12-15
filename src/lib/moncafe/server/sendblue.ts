import { isDemoOrg } from "./org";

// Sendblue (iMessage, falling back to SMS), from SENDBLUE_* in .env.local. Server only. https://docs.sendblue.com
// Replies are read by polling the message list, like Twilio's, so no public URL is needed. On the free plan the line
// is shared: a phone has to be added as a contact and text the number once before it can be messaged.

const config = () => {
  const { SENDBLUE_API_KEY_ID: id, SENDBLUE_API_SECRET_KEY: secret, SENDBLUE_FROM_NUMBER: from } = process.env;
  // One number, KoreFi's: see twilio.
  return isDemoOrg() && id && secret && from ? { id, secret, from } : null;
};
export const sendblueConfigured = () => !!config();

async function call<T>(path: string, body?: Record<string, string>): Promise<T> {
  const c = config();
  if (!c) throw new Error(isDemoOrg() ? "Add the SENDBLUE_ settings to .env.local." : "Text messages aren't set up for this restaurant yet.");
  const res = await fetch(`https://api.sendblue.com/api/${path}`, {
    method: body ? "POST" : "GET",
    headers: { "sb-api-key-id": c.id, "sb-api-secret-key": c.secret, ...(body && { "Content-Type": "application/json" }) },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as T & { message?: string; error_message?: string };
  if (!res.ok) throw new Error(`Sendblue: ${data.error_message || data.message || res.status}`);
  return data;
}

/** iMessage has no *bold* or _italic_, so the marks WhatsApp reads would show as typed. */
export const plainText = (s: string) => s.replace(/\*([^*\n]+)\*/g, "$1").replace(/(^|[\s(])_([^_\n]+)_(?=$|[\s).,!?:])/gm, "$1$2");

/** `phone`: digits with the country code. */
export const sendSendblue = (phone: number, body: string) => call("send-message", { number: `+${phone}`, from_number: config()?.from ?? "", content: plainText(body) });

export type SbMessage = { sid: string; phone: number; text: string; at: number };

/** The latest texts sent to the Sendblue number, oldest first. Voice notes and pictures aren't read yet. */
export async function inboundSendblue(): Promise<SbMessage[]> {
  const to = config()?.from;
  if (!to) return [];
  const query = new URLSearchParams({ is_outbound: "false", sendblue_number: to, limit: "20", order_by: "createdAt", order_direction: "desc" });
  const { data } = await call<{ data?: { message_handle: string; from_number?: string; content?: string; is_outbound?: boolean; group_id?: string; date_sent: string }[] }>(`v2/messages?${query}`);
  return (data ?? [])
    .filter((m) => !m.is_outbound && !m.group_id && m.from_number?.startsWith("+"))
    .map((m) => ({ sid: m.message_handle, phone: Number(m.from_number!.slice(1)), text: m.content ?? "", at: Date.parse(m.date_sent) }))
    .reverse();
}
