import { db } from "@/lib/moncafe/server/db";
import { getMe, looksLikeToken } from "@/lib/moncafe/server/telegram";
import { handler, view } from "@/lib/moncafe/server/http";
import type { ConnectionRow } from "@/lib/moncafe/server/engine";

export const dynamic = "force-dynamic";

export const GET = handler(async () => {
  const rows = await db.select<ConnectionRow>("mc_connections", { org: "eq.moncafe", order: "created_at.desc" });
  return Response.json(rows.map(view));
});

/** Connect a Telegram bot: check the token with Telegram (getMe) before saving it. */
export const POST = handler(async (req: Request) => {
  const { token } = (await req.json().catch(() => ({}))) as { token?: string };
  const t = token?.trim() ?? "";
  if (!looksLikeToken(t)) return Response.json({ error: "That doesn't look like a bot token. It's the line @BotFather sends, like 123456789:AA…" }, { status: 400 });
  const bot = await getMe(t);
  const existing = (await db.select<ConnectionRow>("mc_connections", { org: "eq.moncafe", piece: "eq.telegram-bot" })).find((c) => c.meta.botId === bot.id);
  const meta = { botId: bot.id, username: bot.username, firstName: bot.first_name };
  const row = existing
    ? await db.update<ConnectionRow>("mc_connections", existing.id, { secret: t, name: `@${bot.username}`, meta: { ...existing.meta, ...meta } })
    : await db.insert<ConnectionRow>("mc_connections", { org: "moncafe", piece: "telegram-bot", name: `@${bot.username}`, secret: t, meta });
  return Response.json(view(row));
});
