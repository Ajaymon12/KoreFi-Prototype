// Shared bits for the /api/moncafe route handlers.
import { gateEnabled } from "@/lib/gate";
import { DbError, dbConfigured } from "./db";
import { TelegramError } from "./telegram";
import { AiError } from "./ai";
import { SheetError } from "./sheets";
import { FileError } from "./files";
import type { ConnectionRow } from "./engine";
import type { ConnectionView } from "../pieces";
import { allows, type Level, type Me } from "../people";
import { whoIs } from "./people";
import { LinkError } from "./links";
import { SendblueError } from "./sendblue";
import { SetupError } from "./setupError";
import { NoDataError, withOrg } from "./org";

/** These routes answer only on this machine unless MONCAFE_ALLOW_REMOTE=true (the hosted demo, behind its sign-in). */
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export function guard(req: Request): Response | null {
  const host = req.headers.get("host") ?? "";
  if (process.env.MONCAFE_ALLOW_REMOTE !== "true" && !LOCAL.test(host)) return Response.json({ error: "The Mon' Cafe engine only answers on localhost." }, { status: 403 });
  // Sign-in off makes everyone an admin, which is only right on your own computer.
  if (!LOCAL.test(host) && !gateEnabled()) return Response.json({ error: "Sign-in isn't set up on this site, so Mon' Cafe is locked. Set DEMO_USERS (email:password) and GATE_SECRET, then redeploy." }, { status: 503 });
  if (!dbConfigured()) return Response.json({ error: "Supabase isn't set up: add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to .env.local, then restart npm run dev.", setup: true }, { status: 503 });
  return null;
}

export function fail(e: unknown): Response {
  const known = e instanceof DbError || e instanceof TelegramError || e instanceof AiError || e instanceof SheetError || e instanceof FileError || e instanceof NoDataError || e instanceof LinkError || e instanceof SetupError || e instanceof SendblueError;
  const message = e instanceof Error ? e.message : String(e);
  if (!known) console.error("[moncafe]", e);
  return Response.json({ error: message }, { status: e instanceof NoDataError ? 409 : e instanceof LinkError || e instanceof SetupError || e instanceof SendblueError ? 400 : e instanceof TelegramError || e instanceof SheetError || e instanceof FileError ? 400 : 500 });
}

/** What someone needs to be for this; null when they may go on. */
function refuse(me: Me, need: Level): Response | null {
  if (allows(me, need)) return null;
  return Response.json({ error: me.role === "staff" ? "Staff use KoreFi in the phone app." : need === "admin" ? "Only someone with admin access can change this." : "You can look but not change things here. Ask an admin to make you a manager." }, { status: 403 });
}

/**
 * Wraps a handler with the localhost/setup guard, the role check and error → JSON, and runs it for the org of whoever
 * is asking: everything it reads or changes is theirs (server/org). `need`: the role it takes. Left out,
 * reading takes a viewer and anything else an editor, so a new route that changes something is never open to viewers, and none is open to staff unless it asks for "staff".
 */
export function handler<A extends unknown[]>(fn: (req: Request, ...rest: A) => Promise<Response>, need?: Level) {
  return async (req: Request, ...rest: A) => {
    const blocked = guard(req);
    if (blocked) return blocked;
    try {
      const me = await whoIs(req);
      if (!me) return Response.json({ error: "Sign in required." }, { status: 401 });
      return refuse(me, need ?? (req.method === "GET" ? "viewer" : "editor")) ?? (await withOrg(me.org, () => fn(req, ...rest)));
    } catch (e) {
      return fail(e);
    }
  };
}

/** For /api/admin: KoreFi's own team only. */
export function teamHandler<A extends unknown[]>(fn: (req: Request, me: Me, ...rest: A) => Promise<Response>) {
  return async (req: Request, ...rest: A) => {
    const blocked = guard(req);
    if (blocked) return blocked;
    try {
      const me = await whoIs(req);
      if (!me) return Response.json({ error: "Sign in required." }, { status: 401 });
      if (!me.team) return Response.json({ error: "Only KoreFi's team can do this." }, { status: 403 });
      return await fn(req, me, ...rest);
    } catch (e) {
      return fail(e);
    }
  };
}

export const view = (c: ConnectionRow): ConnectionView => ({
  id: c.id,
  piece: c.piece,
  name: c.name,
  created_at: c.created_at,
  meta: { username: c.meta.username as string | undefined, defaultChatId: c.meta.defaultChatId as string | undefined, defaultChatTitle: c.meta.defaultChatTitle as string | undefined, sheetUrl: c.meta.sheetUrl as string | undefined, staffChatId: c.meta.staffChatId as string | undefined, staffChatTitle: c.meta.staffChatTitle as string | undefined, managerChats: c.meta.managerChats as ConnectionView["meta"]["managerChats"], plays: c.meta.plays as string | undefined, lastRead: c.meta.lastRead as ConnectionView["meta"]["lastRead"] },
});

export type Params<K extends string> = { params: Promise<Record<K, string>> };
