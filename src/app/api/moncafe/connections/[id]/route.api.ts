import { db } from "@/lib/moncafe/server/db";
import { handler, view, type Params } from "@/lib/moncafe/server/http";
import { isPrivatePiece, record } from "@/lib/moncafe/server/people";
import type { ConnectionRow } from "@/lib/moncafe/server/engine";
import { fetchSheetRows, sheetId } from "@/lib/moncafe/server/sheets";

export const dynamic = "force-dynamic";

/** Set the default chat (where "Send message" goes when a step doesn't pick one), the staff group for shift invites, or a manager's own chat (without an id: none). */
export const PATCH = handler(async (req: Request, { params }: Params<"id">) => {
  const { id } = await params;
  const c = await db.one<ConnectionRow>("mc_connections", id);
  if (!c || isPrivatePiece(c.piece)) return Response.json({ error: "Connection not found." }, { status: 404 });
  // A Google Sheet: point the same connection at another sheet, so every agent step that reads it keeps working.
  if (c.piece === "google-sheets") {
    const { sheetUrl } = (await req.json().catch(() => ({}))) as { sheetUrl?: string };
    const url = sheetUrl?.trim() ?? "";
    if (!url) return Response.json({ error: "Paste the new sheet's link." }, { status: 400 });
    const id = sheetId(url); // throws a friendly error if it isn't a sheet link
    const other = (await db.select<ConnectionRow>("mc_connections", { org: "eq.moncafe", piece: "eq.google-sheets" })).find((x) => x.id !== c.id && sheetId(String(x.meta.sheetUrl)) === id);
    if (other) return Response.json({ error: `That sheet is already connected as ${other.name}.` }, { status: 400 });
    const rows = await fetchSheetRows(url); // throws a friendly error if it isn't shared publicly
    const row = await db.update<ConnectionRow>("mc_connections", c.id, { meta: { ...c.meta, sheetUrl: url, lastRead: { at: new Date().toISOString(), rows: rows.length } } });
    await record(req, { action: "integration", text: `Pointed ${c.name} at another sheet` });
    return Response.json(view(row));
  }
  const body = (await req.json()) as { defaultChatId?: string; defaultChatTitle?: string; staffChatId?: string; staffChatTitle?: string; managerId?: string; managerChat?: { id: string; title: string } };
  const chats = { ...(c.meta.managerChats as Record<string, unknown> | undefined) };
  if (body.managerId) {
    if (body.managerChat) chats[body.managerId] = body.managerChat;
    else delete chats[body.managerId];
  }
  const patch = body.managerId ? { managerChats: chats } : body.staffChatId ? { staffChatId: body.staffChatId, staffChatTitle: body.staffChatTitle } : { defaultChatId: body.defaultChatId, defaultChatTitle: body.defaultChatTitle };
  const row = await db.update<ConnectionRow>("mc_connections", id, { meta: { ...c.meta, ...patch } });
  await record(req, { action: "integration", text: `Changed who ${c.name} messages` });
  return Response.json(view(row));
}, "admin");

export const DELETE = handler(async (req: Request, { params }: Params<"id">) => {
  const { id } = await params;
  const c = await db.one<ConnectionRow>("mc_connections", id);
  if (!c || isPrivatePiece(c.piece)) return Response.json({ error: "Connection not found." }, { status: 404 });
  await db.remove("mc_connections", id);
  await record(req, { action: "integration", text: `Disconnected ${c.name}` });
  return new Response(null, { status: 204 });
}, "admin");
