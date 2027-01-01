import { db } from "@/lib/moncafe/server/db";
import { handler, type Params } from "@/lib/moncafe/server/http";
import { restaurantName } from "@/lib/moncafe/server/org";
import { isPrivatePiece } from "@/lib/moncafe/server/people";
import { sendMessage } from "@/lib/moncafe/server/telegram";
import { fetchSheetRows } from "@/lib/moncafe/server/sheets";
import { noteSheetRead, type ConnectionRow } from "@/lib/moncafe/server/engine";

export const dynamic = "force-dynamic";

/** Telegram: sends a real test message. Google Sheets: reads a few rows back, to confirm the sheet is still public. */
export const POST = handler(async (req: Request, { params }: Params<"id">) => {
  const { id } = await params;
  const c = await db.one<ConnectionRow>("mc_connections", id);
  if (!c || isPrivatePiece(c.piece)) return Response.json({ error: "Connection not found." }, { status: 404 });

  if (c.piece === "google-sheets") {
    const rows = await fetchSheetRows(c.meta.sheetUrl as string);
    await noteSheetRead(c.id, rows.length);
    return Response.json({ ok: true, rows: rows.slice(0, 5), count: rows.length });
  }

  // The secret goes to Telegram, so only a bot's may.
  if (!c.piece.startsWith("telegram-")) return Response.json({ error: "That can't be tested here." }, { status: 400 });
  const { chatId } = (await req.json().catch(() => ({}))) as { chatId?: string };
  const chat = chatId || (c.meta.defaultChatId as string | undefined);
  if (!chat) return Response.json({ error: "Pick a chat first." }, { status: 400 });
  const m = await sendMessage(c.secret, chat, `✅ KoreFi is connected to ${restaurantName()}. Your automations will message you here.`);
  return Response.json({ ok: true, messageId: m.message_id });
}, "admin");
