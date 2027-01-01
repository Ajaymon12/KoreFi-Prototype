// The restaurant's own Gmail (Integrations → Gmail): connecting it with Google's sign-in, and sending from it. KoreFi may
// only send, never read (scope gmail.send). One account a restaurant, kept as one mc_connections row (piece "gmail-account")
// whose secret is Google's refresh token, locked (server/seal). Plain fetch, no package. Server only.
//
//   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET   from Google Cloud → Google Auth Platform → Clients (Web application), with
//                                            <site>/api/moncafe/gmail/callback as an authorised redirect address.
// While Google hasn't verified the app (Testing), only listed test users can connect, and Google ends it after 7 days.
import { randomBytes } from "node:crypto";
import type { GmailLast, GmailView } from "../gmail";
import { apiFetch } from "./apiCalls";
import { db } from "./db";
import { siteUrl } from "./mail";
import { currentOrg } from "./org";
import { GMAIL_PIECE } from "./people";
import { lock, seal, unlock, unseal } from "./seal";

const id = () => process.env.GOOGLE_CLIENT_ID?.trim();
const secret = () => process.env.GOOGLE_CLIENT_SECRET?.trim();
export const gmailSetUp = () => !!id() && !!secret();

const SEND = "https://www.googleapis.com/auth/gmail.send";
const WAIT = 12_000;
/** `ended`: Google no longer accepts it, so it has to be connected again. */
type Meta = { by: string; at: string; ended?: boolean; last?: GmailLast };
type Row = { id: string; name: string; secret: string; meta: Meta };
/** What went wrong, for a person to read. */
export class GmailError extends Error {}

const account = async (): Promise<Row | null> => (await db.select<Row>("mc_connections", { piece: `eq.${GMAIL_PIECE}`, order: "created_at.desc", limit: "1" }))[0] ?? null;
export const callbackUrl = (req: Request) => `${siteUrl(req) ?? ""}/api/moncafe/gmail/callback`;

export async function gmailView(req: Request): Promise<GmailView> {
  const row = await account();
  return { setUp: gmailSetUp(), callback: callbackUrl(req), account: row && { email: row.name, by: row.meta.by, at: row.meta.at, ended: !!row.meta.ended, last: row.meta.last ?? null } };
}

// ───────── Connecting ─────────

export const NONCE_COOKIE = "kf_gmail";
type State = { nonce: string; email: string; org: string };

/** Google's page, and the nonce this browser has to bring back: a link made by someone else can't connect their account here. */
export function startConnect(req: Request, email: string): { url: string; nonce: string } {
  if (!gmailSetUp()) throw new GmailError("Google sign-in isn't set up yet.");
  const nonce = randomBytes(18).toString("base64url");
  const state = seal("gmail", { nonce, email, org: currentOrg().id } satisfies State, 10 * 60_000);
  // consent: Google only gives a refresh token when it asks.
  const q = new URLSearchParams({ client_id: id()!, redirect_uri: callbackUrl(req), response_type: "code", scope: `openid email ${SEND}`, access_type: "offline", prompt: "consent", state });
  return { url: `https://accounts.google.com/o/oauth2/v2/auth?${q}`, nonce };
}

async function token(fields: Record<string, string>): Promise<{ access_token?: string; refresh_token?: string; scope?: string; id_token?: string; error?: string }> {
  const res = await apiFetch({ service: "gmail", op: "Sign in" }, "https://oauth2.googleapis.com/token", { method: "POST", cache: "no-store", signal: AbortSignal.timeout(WAIT), body: new URLSearchParams({ client_id: id()!, client_secret: secret()!, ...fields }) });
  const body = (await res.json().catch(() => ({}))) as Awaited<ReturnType<typeof token>>;
  return res.ok ? body : { error: body.error ?? `Google answered ${res.status}` };
}
const forget = (refresh: string) => apiFetch({ service: "gmail", op: "Disconnect" }, "https://oauth2.googleapis.com/revoke", { method: "POST", signal: AbortSignal.timeout(WAIT), body: new URLSearchParams({ token: refresh }) }).catch(() => null);

/** Back from Google. Saves the account and returns its address. */
export async function finishConnect(req: Request, me: { email: string; name: string }, nonce: string | undefined): Promise<string> {
  const q = new URL(req.url).searchParams;
  if (q.get("error")) throw new GmailError(q.get("error") === "access_denied" ? "Gmail wasn't connected. Google didn't get your permission." : "Google couldn't connect this account. Try again.");
  const s = unseal<State>("gmail", q.get("state") ?? "");
  if (!s || !nonce || s.nonce !== nonce || s.email !== me.email || s.org !== currentOrg().id) throw new GmailError("That took too long, or started in another browser. Connect again.");
  const t = await token({ grant_type: "authorization_code", code: q.get("code") ?? "", redirect_uri: callbackUrl(req) });
  if (!t.refresh_token) {
    console.warn("[gmail] connecting:", t.error ?? "no refresh token");
    throw new GmailError("Google couldn't connect this account. Try again.");
  }
  // On Google's page the box for sending can be left empty.
  if (!t.scope?.split(" ").includes(SEND)) {
    await forget(t.refresh_token);
    throw new GmailError("KoreFi needs permission to send email. Connect again and tick that box on Google's page.");
  }
  // Straight from Google over HTTPS, so its signature needs no check.
  const { email } = JSON.parse(Buffer.from(t.id_token?.split(".")[1] ?? "", "base64url").toString() || "{}") as { email?: string };
  if (!email) throw new GmailError("Google didn't say which account this is. Try again.");
  const row = { name: email, secret: lock(t.refresh_token), meta: { by: me.name, at: new Date().toISOString() } satisfies Meta };
  const was = await account();
  if (was) await db.update("mc_connections", was.id, row);
  else await db.insert("mc_connections", { piece: GMAIL_PIECE, ...row });
  return email;
}

/** Google forgets KoreFi too. Returns the address it was. */
export async function disconnect(): Promise<string | null> {
  const row = await account();
  if (!row) return null;
  await db.remove("mc_connections", row.id);
  const refresh = unlock(row.secret);
  if (refresh) await forget(refresh);
  return row.name;
}

// ───────── Sending ─────────

const word = (s: string) => `=?UTF-8?B?${Buffer.from(s.replace(/[\r\n]+/g, " ")).toString("base64")}?=`;
/** A long line of base64 in lines of 76, as email wants. */
const body64 = (s: string) => Buffer.from(s).toString("base64").replace(/.{76}/g, "$&\r\n");
export const isAddress = (s: string) => /^[^\s@<>,;:"]+@[^\s@<>,;:"]+\.[^\s@<>,;:"]+$/.test(s);
/** Long subjects are split between characters: each piece has to stand on its own. */
const subjectOf = (s: string) => (Array.from(s.slice(0, 200)).join("").match(/[\s\S]{1,18}/gu) ?? [""]).map(word).join("\r\n ");

export type Mail = { to: string[]; subject: string; text: string; html: string };
export function mime(from: string, m: Mail): string {
  const edge = `kf-${randomBytes(12).toString("hex")}`;
  const part = (type: string, s: string) => `--${edge}\r\nContent-Type: ${type}; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${body64(s)}\r\n`;
  return `From: ${from}\r\nTo: ${m.to.join(", ")}\r\nSubject: ${subjectOf(m.subject)}\r\nMIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary="${edge}"\r\n\r\n${part("text/plain", m.text)}${part("text/html", m.html)}--${edge}--\r\n`;
}

/** Sends from the connected account. `off`: none is connected, so nothing was tried. Throws a GmailError when it isn't sent, and Integrations shows how the last one went. */
export async function sendGmail(m: Mail, what: string): Promise<"sent" | "off"> {
  const row = gmailSetUp() ? await account() : null;
  if (!row) return "off";
  const to = [...new Set(m.to)].filter(isAddress);
  if (!to.length) return "off";
  const note = (ok: boolean, ended = false) => db.update("mc_connections", row.id, { meta: { ...row.meta, ended, last: { at: new Date().toISOString(), what, to, ok } } satisfies { [k in keyof Meta]: Meta[k] } }).catch(() => null);
  const ended = async () => (await note(false, true), new GmailError(`${row.name} has to be connected again, in Integrations.`));
  const refresh = unlock(row.secret);
  if (!refresh) throw await ended();
  try {
    const t = await token({ grant_type: "refresh_token", refresh_token: refresh });
    if (t.error === "invalid_grant") throw await ended();
    if (!t.access_token) throw new Error(`token: ${t.error}`);
    const res = await apiFetch({ service: "gmail", op: "Send an email" }, "https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(WAIT),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${t.access_token}` },
      body: JSON.stringify({ raw: Buffer.from(mime(row.name, { ...m, to })).toString("base64url") }),
    });
    if (!res.ok) throw new Error(`send: ${res.status} ${((await res.json().catch(() => ({}))) as { error?: { message?: string } }).error?.message ?? ""}`);
  } catch (e) {
    if (e instanceof GmailError) throw e;
    console.warn("[gmail]", e instanceof Error ? e.message : e);
    await note(false);
    throw new GmailError("Gmail didn't send it. Try again in a minute.");
  }
  await note(true);
  return "sent";
}
