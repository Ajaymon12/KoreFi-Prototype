import { db } from "@/lib/moncafe/server/db";
import { handler, type Params } from "@/lib/moncafe/server/http";
import { sendMessage } from "@/lib/moncafe/server/telegram";
import type { ConnectionRow } from "@/lib/moncafe/server/engine";

export const dynamic = "force-dynamic";

/** Sends a real test message to the chosen (or default) chat. */
export const POST = handler(async (req: Request, { params }: Params<"id">) => {
  const { id } = await params;
  const c = await db.one<ConnectionRow>("mc_connections", id);
  if (!c) return Response.json({ error: "Connection not found." }, { status: 404 });
  const { chatId } = (await req.json().catch(() => ({}))) as { chatId?: string };
  const chat = chatId || (c.meta.defaultChatId as string | undefined);
  if (!chat) return Response.json({ error: "Pick a chat first." }, { status: 400 });
  const m = await sendMessage(c.secret, chat, "✅ KoreFi is connected to Mon' Cafe. Your automations will message you here.");
  return Response.json({ ok: true, messageId: m.message_id });
});
