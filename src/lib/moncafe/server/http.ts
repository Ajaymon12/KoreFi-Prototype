// Shared bits for the /api/moncafe route handlers.
import { gateEnabled } from "@/lib/gate";
import { DbError, dbConfigured } from "./db";
import { TelegramError } from "./telegram";
import { AiError } from "./ai";
import { SheetError } from "./sheets";
import { FileError } from "./files";
import type { ConnectionRow } from "./engine";
import type { ConnectionView } from "../pieces";
import { allows, type AccessRole } from "../people";
import { whoIs } from "./people";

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
  const known = e instanceof DbError || e instanceof TelegramError || e instanceof AiError || e instanceof SheetError || e instanceof FileError;
  const message = e instanceof Error ? e.message : String(e);
  if (!known) console.error("[moncafe]", e);
  return Response.json({ error: message }, { status: e instanceof TelegramError || e instanceof SheetError || e instanceof FileError ? 400 : 500 });
}

/** What someone needs to be for this; null when they may go on. */
async function refuse(req: Request, need: AccessRole): Promise<Response | null> {
  const me = await whoIs(req);
  if (!me) return Response.json({ error: "Sign in required." }, { status: 401 });
  if (allows(me.role, need)) return null;
  return Response.json({ error: need === "admin" ? "Only an admin can change this." : "You can look but not change things here. Ask an admin for Editor access." }, { status: 403 });
}

/**
 * Wraps a handler with the localhost/setup guard, the role check and error → JSON. `need`: the role it takes. Left out,
 * reading takes a viewer and anything else an editor, so a new route that changes something is never open to viewers.
 */
export function handler<A extends unknown[]>(fn: (req: Request, ...rest: A) => Promise<Response>, need?: AccessRole) {
  return async (req: Request, ...rest: A) => {
    const blocked = guard(req);
    if (blocked) return blocked;
    try {
      const refused = await refuse(req, need ?? (req.method === "GET" ? "viewer" : "editor"));
      if (refused) return refused;
      return await fn(req, ...rest);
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
