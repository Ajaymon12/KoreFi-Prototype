// People who can sign in, who is asking, and the log of what they changed. Server only (proxy and route handlers).
// Two kinds of login: the ones in DEMO_USERS (lib/gate, always admins) and the ones added in Settings. The added ones
// and the log are mc_connections rows, one each, so neither needs a new table. The connections API leaves them out.

import { GATE_COOKIE, gateEnabled, gateUsers, readSession } from "@/lib/gate";
import { db, dbConfigured, everyOrg } from "./db";
import { DEMO_ORG, isDemoOrg } from "./org";
import { orgById } from "./orgs";
import { accessFor, savedAccess, type Access, type LogAction, type LogEntry, type Me, type PersonView } from "../people";
import { describeChanges, type FlowDefinition } from "../pieces";

export const PERSON_PIECE = "workspace-person";
/** A one-time link to set a password (links). */
export const INVITE_PIECE = "workspace-invite";
/** How far a new restaurant's setup is (setup). */
export const SETUP_PIECE = "workspace-setup";
/** A one-time link to connect KoreFi's own Telegram bot (sharedBot). */
export const LINK_PIECE = "telegram-link";
/** A month of uploaded sales (sales). */
export const SALES_PIECE = "sales-month";
/** What the delivery apps paid each store, a row a month (storePayouts). */
export const PAYOUTS_PIECE = "store-payouts";
/** An outlet's stock, from the counts staff shared (stock). */
export const STOCK_PIECE = "stock-now";
/** A phone that gets notifications (phones). */
export const PHONE_PIECE = "alert-phone";
export const LOG_PIECE = "change-log";
/** A person's Claude, connected to KoreFi (claude/auth). */
export const CLAUDE_PIECE = "claude-link";
/** The Gmail KoreFi sends from (gmail). */
export const GMAIL_PIECE = "gmail-account";
/** A supplier's email and prices (vendors). */
export const VENDOR_PIECE = "vendor-email";
/** Rows that aren't connections, so the connections routes can't touch them: these, and what KoreFi keeps
 *  (the names in server/boards, server/menuBook, server/stockBook, server/knowledge, server/invites and server/files). */
const PRIVATE = new Set([PERSON_PIECE, INVITE_PIECE, SALES_PIECE, SETUP_PIECE, LINK_PIECE, STOCK_PIECE, PHONE_PIECE, LOG_PIECE, CLAUDE_PIECE, GMAIL_PIECE, VENDOR_PIECE, PAYOUTS_PIECE, "dashboard", "menu", "stock-list", "knowledge-base", "schedule-invites", "file-upload"]);
/** For a query: everything but those. */
export const NOT_PRIVATE = `not.in.(${[...PRIVATE].join(",")})`;
export const isPrivatePiece = (piece: string) => PRIVATE.has(piece);

/** Read the access with savedAccess: it may be from before the roles changed. */
type PersonMeta = Partial<Access> & { name: string; addedBy?: string; /** Sessions from before this (ms) have ended. */ sessionsFrom?: number };
export type PersonRow = { id: string; org: string; piece: string; name: string; secret: string; meta: PersonMeta; created_at: string };

const CACHE_MS = 5_000;
const people = new Map<string, { at: number; row: PersonRow | null }>();

/**
 * The login with this email, whichever org it's in: an email belongs to one org, and that's how KoreFi knows where
 * someone signing in belongs. Read on every request, so kept for a few seconds. `fresh` skips that.
 */
export async function personRow(email: string, fresh = false): Promise<PersonRow | null> {
  const kept = people.get(email);
  if (!fresh && kept && Date.now() - kept.at < CACHE_MS) return kept.row;
  const [row = null] = dbConfigured() ? await everyOrg.select<PersonRow>("mc_connections", { piece: `eq.${PERSON_PIECE}`, name: `eq.${email}`, order: "created_at.asc", limit: "1" }) : [];
  if (people.size > 500) people.clear();
  people.set(email, { at: Date.now(), row });
  return row;
}
export const forgetPeople = () => people.clear();

/** The people added to this org. */
export const orgPeople = () => db.select<PersonRow>("mc_connections", { piece: `eq.${PERSON_PIECE}`, order: "created_at.asc" });

/** "anna.lee@x.com" → "Anna Lee", for logins that have no name of their own. */
const nameFrom = (email: string) =>
  email
    .split("@")[0]
    .split(/[._-]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");

export async function listPeople(): Promise<PersonView[]> {
  // DEMO_USERS are KoreFi's own logins, all in the demo org.
  const fixed = (isDemoOrg() ? [...gateUsers().keys()] : []).map((email): PersonView => ({ id: email, email, name: nameFrom(email), ...accessFor("owner"), fixed: true }));
  const added = (await orgPeople()).filter((r) => !gateUsers().has(r.name)).map((r): PersonView => ({ id: r.id, email: r.name, name: r.meta.name, ...(savedAccess(r.meta) ?? accessFor("viewer")), fixed: false, addedAt: r.created_at, addedBy: r.meta.addedBy }));
  return [...fixed, ...added];
}

/** The person behind a session cookie, or null: signed out, expired, removed, or their password was reset since. */
export async function personOf(token: string | undefined): Promise<Me | null> {
  const s = await readSession(token);
  return s && personBy(s.email, s.issued);
}

/** The person with this email, if they still have access and whatever proves it's them was issued (ms) since their
 *  password was last reset and since they were added. */
export async function personBy(email: string, issued: number): Promise<Me | null> {
  if (gateUsers().has(email)) return { email, name: nameFrom(email), ...accessFor("owner"), gate: true, org: DEMO_ORG, team: true };
  // Not in what's kept: they may have been added in the last few seconds.
  const r = (await personRow(email)) ?? (await personRow(email, true));
  // A minute's slack: the database and this server don't share a clock.
  const access = r && savedAccess(r.meta);
  if (!r || !access || issued < (r.meta.sessionsFrom ?? 0) || issued + 60_000 < Date.parse(r.created_at)) return null;
  const org = await orgById(r.org);
  return org && { email: r.name, name: r.meta.name, ...access, gate: true, org, team: false };
}

function cookieOf(req: Request): string | undefined {
  const raw = (req.headers.get("cookie") ?? "").split(/;\s*/).find((c) => c.startsWith(`${GATE_COOKIE}=`))?.slice(GATE_COOKIE.length + 1);
  try {
    return raw && decodeURIComponent(raw);
  } catch {
    return undefined;
  }
}

/** Who is asking. With sign-in off (no DEMO_USERS: a developer's computer) it's an unnamed admin. */
export async function whoIs(req: Request): Promise<Me | null> {
  if (!gateEnabled()) return { email: "", name: "Someone on this computer", ...accessFor("owner"), gate: false, org: DEMO_ORG, team: true };
  return personOf(cookieOf(req));
}

// ───────── The change log ─────────

type LogMeta = Omit<LogEntry, "id"> & { /** An edit's starting point, so a string of autosaves reads as one change. */ before?: FlowDefinition };
type LogRow = { id: string; meta: LogMeta; created_at: string };
type Entry = { action: LogAction; text: string; detail?: string; flowId?: string };

const write = (by: LogEntry["by"], e: Entry & { before?: FlowDefinition }) => db.insert<LogRow>("mc_connections", { piece: LOG_PIECE, name: e.action, secret: "", meta: { ...e, by, at: new Date().toISOString() } });

/** Logged after the change is made. A log that can't be written never undoes or blocks the change. */
async function quietly(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    console.warn("[moncafe] change log:", e instanceof Error ? e.message : e);
  }
}

export const record = (req: Request, e: Entry, as?: LogEntry["by"]) =>
  quietly(async () => {
    const me = as ?? (await whoIs(req));
    if (me) await write({ email: me.email, name: me.name }, e);
  });

const SAME_EDIT = 30 * 60_000;

/** The builder saves every change as it's made: one person's edits to an agent, up to half an hour apart, are one entry. */
/** `as`: who, when the request has no cookie; `via`: what they used, like " with Claude". */
export const recordEdit = (req: Request, flow: { id: string; name: string }, before: FlowDefinition, after: FlowDefinition, as?: LogEntry["by"], via = "") =>
  quietly(async () => {
    const me = as ?? (await whoIs(req));
    if (!me) return;
    const [last] = await db.select<LogRow>("mc_connections", { piece: `eq.${LOG_PIECE}`, "meta->>flowId": `eq.${flow.id}`, order: "created_at.desc", limit: "1" });
    const going = last?.meta.action === "edit" && last.meta.text.endsWith(" with Claude") === !!via && last.meta.by.email === me.email && Date.now() - Date.parse(last.meta.at) < SAME_EDIT ? last : null;
    const from = going?.meta.before ?? before;
    // describeChanges leaves out a step's note, stage and error handling, or the edits may have been undone.
    const what = describeChanges(from, after);
    const e = { action: "edit" as const, text: `Edited ${flow.name}${via}`, detail: what === "No changes to the steps" ? "Notes or small settings" : what, flowId: flow.id, before: from };
    if (going) await db.update("mc_connections", going.id, { meta: { ...going.meta, ...e, at: new Date().toISOString() } });
    else await write({ email: me.email, name: me.name }, e);
  });

export async function readLog(limit = 300): Promise<LogEntry[]> {
  const rows = await db.select<LogRow>("mc_connections", { piece: `eq.${LOG_PIECE}`, order: "created_at.desc", limit: String(limit) });
  return rows
    .map(({ id, meta }): LogEntry => ({ id, at: meta.at, by: meta.by, action: meta.action, text: meta.text, detail: meta.detail, flowId: meta.flowId }))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
