import { apiFetch } from "./apiCalls";
import { isDemoOrg } from "./org";

// Twilio's WhatsApp Sandbox (free trial), from TWILIO_* in .env.local. Server only. Replies are read by polling the
// message list, like Telegram's getUpdates, so no public URL is needed.

const config = () => {
  const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: token, TWILIO_WHATSAPP_FROM: from } = process.env;
  // One number, KoreFi's: its messages are the demo's, so no other org may read or send with it.
  return isDemoOrg() && sid && token && from ? { sid, token, from: `whatsapp:${from.replace(/^whatsapp:/, "")}` } : null;
};
export const whatsappConfigured = () => !!config();

async function call<T>(path: string, body?: Record<string, string>): Promise<T> {
  const c = config();
  if (!c) throw new Error(isDemoOrg() ? "Add the TWILIO_ settings to .env.local." : "WhatsApp isn't set up for this restaurant yet.");
  const res = await apiFetch({ service: "twilio", op: body ? "Send WhatsApp" : "Check for replies", routine: !body }, `https://api.twilio.com/2010-04-01/Accounts/${c.sid}/${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Basic ${Buffer.from(`${c.sid}:${c.token}`).toString("base64")}` },
    body: body && new URLSearchParams(body),
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as T & { message?: string };
  if (!res.ok) throw new Error(`Twilio: ${data.message ?? res.status}`);
  return data;
}

/** `phone`: digits with the country code. */
export const sendWhatsApp = (phone: number, body: string) => call("Messages.json", { From: config()!.from, To: `whatsapp:+${phone}`, Body: body.slice(0, 1550) });

export type WaMessage = { sid: string; phone: number; text: string; at: number };

/** The latest messages sent to the sandbox number, oldest first. */
export async function inboundWhatsApp(): Promise<WaMessage[]> {
  const to = config()?.from;
  if (!to) return [];
  const { messages } = await call<{ messages: { sid: string; from: string; body: string; direction: string; date_created: string }[] }>(`Messages.json?To=${encodeURIComponent(to)}&PageSize=20`);
  return messages
    .filter((m) => m.direction === "inbound" && m.from.startsWith("whatsapp:+"))
    .map((m) => ({ sid: m.sid, phone: Number(m.from.slice("whatsapp:+".length)), text: m.body, at: Date.parse(m.date_created) }))
    .reverse();
}

// ───────── Phone calls (Twilio Voice) ─────────
// The WhatsApp sandbox number can't call: calls come from TWILIO_VOICE_FROM, a Twilio number that can (or, on a trial,
// they reach only numbers verified in Twilio). MONCAFE_CALL_TO sends every call to one phone, for the demo.

export const voiceConfigured = () => isDemoOrg() && !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_VOICE_FROM);

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The TwiML a call reads: the message twice, with a pause. No webhook, so it works on localhost. */
export const callTwiml = (say: string) => `<Response><Say voice="Polly.Joanna">${xml(say)}</Say><Pause length="1"/><Say voice="Polly.Joanna">Again: ${xml(say)}</Say></Response>`;

/** Who a call actually rings: MONCAFE_CALL_TO in the demo, else their own number. Null: nobody to call. */
export function callTarget(phone?: string | null): string | null {
  const to = (process.env.MONCAFE_CALL_TO || phone || "").replace(/[^\d+]/g, "");
  if (!to) return null;
  return to.startsWith("+") ? to : `+${to.length === 10 ? `1${to}` : to}`;
}

/** Phones `phone` and reads `say`. Returns Twilio's status ("queued"). */
export async function placeCall(phone: string | null | undefined, say: string): Promise<{ to: string; status: string; sid: string }> {
  const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: token, TWILIO_VOICE_FROM: from } = process.env;
  if (!isDemoOrg()) throw new Error("Phone calls aren't set up for this restaurant yet.");
  if (!sid || !token || !from) throw new Error("Add TWILIO_VOICE_FROM (a Twilio number that can make calls) to .env.local to make real calls.");
  const to = callTarget(phone);
  if (!to) throw new Error("There's no phone number to call.");
  const res = await apiFetch({ service: "twilio", op: "Place a phone call" }, `https://api.twilio.com/2010-04-01/Accounts/${sid}/Calls.json`, {
    method: "POST",
    headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}` },
    body: new URLSearchParams({ To: to, From: from, Twiml: callTwiml(say) }),
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as { sid?: string; status?: string; message?: string };
  if (!res.ok) throw new Error(`Twilio call: ${data.message ?? res.status}`);
  return { to, status: data.status ?? "queued", sid: data.sid ?? "" };
}
