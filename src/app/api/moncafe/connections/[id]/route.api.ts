import { db } from "@/lib/moncafe/server/db";
import { handler, view, type Params } from "@/lib/moncafe/server/http";
import type { ConnectionRow } from "@/lib/moncafe/server/engine";

export const dynamic = "force-dynamic";

/** Set the default chat (where "Send message" goes when a step doesn't pick one), the staff group for shift invites, or a manager's own chat (without an id: none). */
export const PATCH = handler(async (req: Request, { params }: Params<"id">) => {
  const { id } = await params;
  const c = await db.one<ConnectionRow>("mc_connections", id);
  if (!c) return Response.json({ error: "Connection not found." }, { status: 404 });
  const body = (await req.json()) as { defaultChatId?: string; defaultChatTitle?: string; staffChatId?: string; staffChatTitle?: string; managerId?: string; managerChat?: { id: string; title: string } };
  const chats = { ...(c.meta.managerChats as Record<string, unknown> | undefined) };
  if (body.managerId) {
    if (body.managerChat) chats[body.managerId] = body.managerChat;
    else delete chats[body.managerId];
  }
  const patch = body.managerId ? { managerChats: chats } : body.staffChatId ? { staffChatId: body.staffChatId, staffChatTitle: body.staffChatTitle } : { defaultChatId: body.defaultChatId, defaultChatTitle: body.defaultChatTitle };
  const row = await db.update<ConnectionRow>("mc_connections", id, { meta: { ...c.meta, ...patch } });
  return Response.json(view(row));
});

export const DELETE = handler(async (_req: Request, { params }: Params<"id">) => {
  const { id } = await params;
  await db.remove("mc_connections", id);
  return new Response(null, { status: 204 });
});
