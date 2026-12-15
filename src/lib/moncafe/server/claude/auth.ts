// Sign-in for the Claude connector (api/mcp): OAuth 2.1 with PKCE, the way Claude's custom connectors expect it
// (claude.com/docs/connectors/building/authentication). Claude registers itself (api/oauth/register), sends the person
// to /connect, where they sign in to KoreFi and say yes, then swaps the code for tokens (api/oauth/token).
//
// One mc_connections row per connection, named by the person's email. Only hashes of the code and tokens are kept. A
// token works for the connector alone, never for KoreFi's own API, and every request checks that the person still has
// access and with which role: removing them or resetting their password ends it. Server only.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { db, everyOrg } from "../db";
import { withOrg } from "../org";
import { orgById } from "../orgs";
import { CLAUDE_PIECE, personBy } from "../people";
import type { Me } from "../../people";

export const SCOPE = "workflows";
const CODE_MS = 5 * 60_000;
const ACCESS_MS = 60 * 60_000;
const REFRESH_MS = 60 * 24 * 60 * 60_000;
/** The last refresh token still works this long, for an answer Claude never received. */
const GRACE_MS = 2 * 60_000;

type Meta = { stage: "code" | "on"; client: string; origin: string; redirect?: string; challenge?: string; /** When the code or the access token stops working (ms). */ until: number; refresh?: string; refreshUntil?: number; previous?: string; previousUntil?: number; /** When the person said yes (ms). */ connectedAt: number };
type Row = { id: string; org: string; name: string; secret: string; meta: Meta };
/** Every connection, whoever's: a code or token comes with nothing else to say which org it's for. Found by its hash. */
const MINE = { piece: `eq.${CLAUDE_PIECE}` };

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const token = (kind: string) => `kf_${kind}_${randomBytes(32).toString("base64url")}`;

/** The site as the visitor sees it. */
export function originOf(req: Request): string {
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? new URL(req.url).host;
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0] ?? (/^(localhost|127\.0\.0\.1)(:|$)/.test(host) ? "http" : "https");
  return `${proto}://${host}`;
}
export const mcpUrl = (req: Request) => `${originOf(req)}/api/mcp`;

// ───────── Claude registering itself ─────────

/** Codes are only ever sent to Claude: its own address, or Claude Code on the person's computer. */
export function allowedRedirect(uri: unknown): uri is string {
  if (typeof uri !== "string" || uri.length > 300) return false;
  if (uri === "https://claude.ai/api/mcp/auth_callback" || uri === "https://claude.com/api/mcp/auth_callback") return true;
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?\/callback$/.test(uri);
}

// Its own key, so nothing signed here can pass for a KoreFi session (lib/gate).
const sign = (s: string) => {
  if (!process.env.GATE_SECRET) throw new Error("GATE_SECRET is not set");
  return createHmac("sha256", `claude-client:${process.env.GATE_SECRET}`).update(s).digest("base64url");
};

/** The registration is the client id itself, signed, so strangers registering store nothing. */
export function makeClient(redirects: string[]): string {
  const body = Buffer.from(JSON.stringify({ r: redirects })).toString("base64url");
  return `${body}.${sign(body)}`;
}
function redirectsOf(client: string): string[] | null {
  const [body, sig = ""] = client.split(".");
  const want = Buffer.from(sign(body));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  return (JSON.parse(Buffer.from(body, "base64url").toString()) as { r: string[] }).r;
}
const noPort = (u: string) => u.replace(/^(http:\/\/[^/:]+):\d+/, "$1");

// ───────── The person saying yes ─────────

export type AuthorizeParams = { client_id: string; redirect_uri: string; response_type: string; code_challenge: string; code_challenge_method: string; state: string; resource: string };

/** Null when the request is Claude's and complete; otherwise what's wrong with it. Nobody is sent on until it's null. */
export function badAuthorize(p: AuthorizeParams, req: Request): string | null {
  const known = p.client_id ? redirectsOf(p.client_id) : null;
  // Claude Code picks a new port each time, so its port isn't compared.
  if (!known || !allowedRedirect(p.redirect_uri) || !known.some((r) => noPort(r) === noPort(p.redirect_uri))) return "This link didn't come from Claude. Start again from Claude's connector settings.";
  if (p.response_type !== "code" || p.code_challenge_method !== "S256" || !/^[\w-]{43,128}$/.test(p.code_challenge)) return "Claude's request is missing something. Start again from Claude's connector settings.";
  if (p.resource && p.resource.replace(/\/$/, "") !== mcpUrl(req)) return "This request is for a different site.";
  return null;
}

export const backTo = (p: AuthorizeParams, answer: Record<string, string>) => {
  const u = new URL(p.redirect_uri);
  for (const [k, v] of Object.entries({ ...answer, ...(p.state && { state: p.state }) })) u.searchParams.set(k, v);
  return u.toString();
};

export async function approve(req: Request, me: Me, p: AuthorizeParams): Promise<string> {
  // Tidy away this person's unfinished and expired ones.
  const now = Date.now();
  for (const r of await rowsOf(me.email)) if (dead(r.meta, now)) await db.remove("mc_connections", r.id);
  const code = token("code");
  const meta: Meta = { stage: "code", client: hash(p.client_id), origin: originOf(req), redirect: p.redirect_uri, challenge: p.code_challenge, until: now + CODE_MS, connectedAt: now };
  await db.insert("mc_connections", { piece: CLAUDE_PIECE, name: me.email, secret: hash(code), meta });
  return code;
}
const dead = (m: Meta, now: number) => (m.stage === "code" ? m.until : (m.refreshUntil ?? 0)) < now;

// ───────── Tokens ─────────

type Tokens = { access_token: string; token_type: "Bearer"; expires_in: number; refresh_token: string; scope: string };

/** New tokens on `row`, if nobody changed it since it was read: a code or refresh token used twice gets nothing. */
async function issue(row: Row, where: Record<string, string>): Promise<Tokens | null> {
  const access = token("at");
  const refresh = token("rt");
  const now = Date.now();
  const meta: Meta = { stage: "on", client: row.meta.client, origin: row.meta.origin, until: now + ACCESS_MS, refresh: hash(refresh), refreshUntil: now + REFRESH_MS, ...(row.meta.refresh && { previous: row.meta.refresh, previousUntil: now + GRACE_MS }), connectedAt: row.meta.connectedAt };
  const done = await db.updateWhere<Row>("mc_connections", { ...MINE, id: `eq.${row.id}`, ...where }, { secret: hash(access), meta });
  return done.length ? { access_token: access, token_type: "Bearer", expires_in: ACCESS_MS / 1000, refresh_token: refresh, scope: SCOPE } : null;
}

export async function redeemCode(p: { code: string; client_id: string; redirect_uri: string; code_verifier: string }): Promise<{ tokens: Tokens; me: Me } | null> {
  const secret = hash(p.code);
  const [row] = await everyOrg.select<Row>("mc_connections", { ...MINE, secret: `eq.${secret}` });
  if (!row || row.meta.stage !== "code") return null;
  return inOrgOf(row, () => redeem(row, secret, p));
}

/** Runs `fn` for the connection's org. Null when that org is gone or switched off. */
async function inOrgOf<T>(row: Row, fn: () => Promise<T | null>): Promise<T | null> {
  const org = await orgById(row.org);
  return org && withOrg(org, fn);
}

/** The person the connection is for, if they still have access and are still in its org. */
async function ownerOf(row: Row): Promise<Me | null> {
  const me = await personBy(row.name, row.meta.connectedAt);
  return me?.org.id === row.org ? me : null;
}

async function redeem(row: Row, secret: string, p: { client_id: string; redirect_uri: string; code_verifier: string }): Promise<{ tokens: Tokens; me: Me } | null> {
  const m = row.meta;
  const fits = m.until > Date.now() && m.client === hash(p.client_id) && m.redirect === p.redirect_uri && createHash("sha256").update(p.code_verifier).digest("base64url") === m.challenge;
  // A wrong try uses the code up.
  const me = fits ? await ownerOf(row) : null;
  if (!me) {
    await db.remove("mc_connections", row.id);
    return null;
  }
  const tokens = await issue(row, { secret: `eq.${secret}` });
  return tokens && { tokens, me };
}

export async function renew(p: { refresh_token: string; client_id: string }): Promise<Tokens | null> {
  const h = hash(p.refresh_token);
  const now = Date.now();
  let [row] = await everyOrg.select<Row>("mc_connections", { ...MINE, "meta->>refresh": `eq.${h}` });
  if (!row) {
    [row] = await everyOrg.select<Row>("mc_connections", { ...MINE, "meta->>previous": `eq.${h}` });
    if (!row) return null;
    const old = row;
    // An old refresh token coming back means someone else has a copy: end the connection.
    if ((row.meta.previousUntil ?? 0) < now) {
      await inOrgOf(old, async () => {
        await db.remove("mc_connections", old.id);
        return null;
      });
      return null;
    }
  }
  if (row.meta.client !== hash(p.client_id) || (row.meta.refreshUntil ?? 0) < now || !(await ownerOf(row))) return null;
  const found = row;
  return inOrgOf(found, () => issue(found, { secret: `eq.${found.secret}` }));
}

/** Who the connector is working for, or null: no token, expired, disconnected, or they've lost access. */
export async function personOfToken(req: Request): Promise<Me | null> {
  const t = /^Bearer\s+(kf_at_[\w-]+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!t) return null;
  const [row] = await everyOrg.select<Row>("mc_connections", { ...MINE, secret: `eq.${hash(t)}` });
  if (!row || row.meta.stage !== "on" || row.meta.until < Date.now() || row.meta.origin !== originOf(req)) return null;
  return ownerOf(row);
}

// ───────── Settings ─────────

const rowsOf = (email: string) => db.select<Row>("mc_connections", { ...MINE, name: `eq.${email}`, order: "created_at.desc" });

export const linksOf = async (email: string) =>
  (await rowsOf(email)).filter((r) => r.meta.stage === "on" && !dead(r.meta, Date.now())).map((r) => ({ id: r.id, connectedAt: new Date(r.meta.connectedAt).toISOString() }));

export async function disconnect(email: string, id: string): Promise<boolean> {
  const row = (await rowsOf(email)).find((r) => r.id === id);
  if (row) await db.remove("mc_connections", row.id);
  return !!row;
}
