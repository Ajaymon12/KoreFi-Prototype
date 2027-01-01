import { db } from "@/lib/moncafe/server/db";
import { handler, type Params } from "@/lib/moncafe/server/http";
import { isPrivatePiece } from "@/lib/moncafe/server/people";
import { pollConnection } from "@/lib/moncafe/server/scheduler";
import type { ConnectionRow } from "@/lib/moncafe/server/engine";

export const dynamic = "force-dynamic";

/** "Find my chat": reads the bot's new messages and lists the chats that wrote to it recently. */
export const POST = handler(async (_req: Request, { params }: Params<"id">) => {
  const { id } = await params;
  const c = await db.one<ConnectionRow>("mc_connections", id);
  if (!c || isPrivatePiece(c.piece)) return Response.json({ error: "Connection not found." }, { status: 404 });
  const chats = await pollConnection(c);
  return Response.json(chats);
}, "admin");
