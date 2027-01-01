import { db } from "@/lib/moncafe/server/db";
import { handler, type Params } from "@/lib/moncafe/server/http";
import { pollConnection } from "@/lib/moncafe/server/scheduler";
import type { ConnectionRow } from "@/lib/moncafe/server/engine";

export const dynamic = "force-dynamic";

/** "Find my chat": reads the bot's new messages and lists the chats that wrote to it recently. */
export const POST = handler(async (_req: Request, { params }: Params<"id">) => {
  const { id } = await params;
  const c = await db.one<ConnectionRow>("mc_connections", id);
  // Only a bot: its secret goes to Telegram.
  if (c?.piece !== "telegram-bot") return Response.json({ error: "Connection not found." }, { status: 404 });
  const chats = await pollConnection(c);
  return Response.json(chats);
}, "admin");
