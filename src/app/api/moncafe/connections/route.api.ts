import { currentOrg, isDemoOrg } from "@/lib/moncafe/server/org";
import { db, everyOrg } from "@/lib/moncafe/server/db";
import { getMe, looksLikeToken } from "@/lib/moncafe/server/telegram";
import { fetchSheetRows, sheetId, sheetLabel } from "@/lib/moncafe/server/sheets";
import { handler, view } from "@/lib/moncafe/server/http";
import { KNOWLEDGE_PIECE } from "@/lib/moncafe/server/knowledge";
import { INVITES_PIECE, STAFF_PIECE } from "@/lib/moncafe/server/invites";
import { DEMO_STAFF } from "@/lib/moncafe/demoStaff";
import { FILES_PIECE } from "@/lib/moncafe/server/files";
import { CLAUDE_PIECE, LOG_PIECE, PERSON_PIECE, record } from "@/lib/moncafe/server/people";
import type { ConnectionRow, FlowRow } from "@/lib/moncafe/server/engine";

export const dynamic = "force-dynamic";

export const GET = handler(async () => {
  const [rows, flows] = await Promise.all([db.select<ConnectionRow>("mc_connections", { piece: `not.in.(${KNOWLEDGE_PIECE},${INVITES_PIECE},${FILES_PIECE},${PERSON_PIECE},${LOG_PIECE},${CLAUDE_PIECE})`, order: "created_at.desc" }), db.select<FlowRow>("mc_flows", {})]);
  // Which agents read each sheet, so Integrations can say what a disconnect breaks.
  const defs = flows.map((f) => ({ name: f.name, json: JSON.stringify(f.definition ?? {}) }));
  return Response.json(rows.map((c) => (c.piece === "google-sheets" ? { ...view(c), usedBy: defs.filter((d) => d.json.includes(`"${c.id}"`)).map((d) => d.name) } : view(c))));
});

/**
 * Connect a Telegram bot (token, checked with Telegram's getMe) or a public Google Sheet (link, checked by
 * reading it) — whichever field the browser sent. Sheets can be many (one per agent); the same sheet twice updates it.
 */
export const POST = handler(async (req: Request) => {
  const body = (await req.json().catch(() => ({}))) as { token?: string; sheetUrl?: string; name?: string; plays?: string };

  if (body.sheetUrl !== undefined) {
    const url = body.sheetUrl.trim();
    if (!url) return Response.json({ error: "Paste the sheet's link." }, { status: 400 });
    await fetchSheetRows(url); // throws a friendly error if it isn't a sheet, or isn't shared publicly
    const name = body.name?.trim() || sheetLabel(url);
    const existing = (await db.select<ConnectionRow>("mc_connections", { piece: "eq.google-sheets" })).find((c) => sheetId(String(c.meta.sheetUrl)) === sheetId(url));
    const row = existing
      ? await db.update<ConnectionRow>("mc_connections", existing.id, { name, meta: { sheetUrl: url } })
      : await db.insert<ConnectionRow>("mc_connections", { piece: "google-sheets", name, secret: "", meta: { sheetUrl: url } });
    await record(req, { action: "integration", text: `Connected the sheet ${row.name}` });
    return Response.json(view(row));
  }

  const t = body.token?.trim() ?? "";
  if (!looksLikeToken(t)) return Response.json({ error: "That doesn't look like a bot token. It's the line @BotFather sends, like 123456789:AA…" }, { status: 400 });
  const bot = await getMe(t);
  // One bot, one restaurant: Telegram hands each message to whoever reads it first, so a shared bot would mix two up.
  const taken = await everyOrg.select<{ id: string }>("mc_connections", { select: "id", piece: `in.(telegram-bot,${STAFF_PIECE})`, "meta->>botId": `eq.${bot.id}`, org: `neq.${currentOrg().id}`, limit: "1" });
  if (taken.length) return Response.json({ error: `@${bot.username} is already connected to another KoreFi workspace. Make a new bot with @BotFather.` }, { status: 400 });

  // A bot that plays a staff member. Kept apart from the KoreFi bot, so agents never send from it.
  const mine = (await db.select<ConnectionRow>("mc_connections", { piece: `in.(telegram-bot,${STAFF_PIECE})` })).filter((c) => c.meta.botId === bot.id);
  if (body.plays !== undefined) {
    const who = isDemoOrg() ? DEMO_STAFF.find((d) => d.id === body.plays) : undefined;
    if (!who) return Response.json({ error: "Unknown staff member." }, { status: 400 });
    if (mine.some((c) => c.piece === "telegram-bot")) return Response.json({ error: `@${bot.username} is your KoreFi bot. ${who.name.split(" ")[0]} needs a bot of their own.` }, { status: 400 });
    const other = mine.find((c) => c.meta.plays !== who.id);
    if (other) return Response.json({ error: `@${bot.username} already plays ${DEMO_STAFF.find((d) => d.id === other.meta.plays)?.name ?? "someone else"}.` }, { status: 400 });
    const row = { name: `@${bot.username}`, secret: t, meta: { botId: bot.id, username: bot.username, plays: who.id } };
    const was = (await db.select<ConnectionRow>("mc_connections", { piece: `eq.${STAFF_PIECE}` })).find((c) => c.meta.plays === who.id);
    const staff = was ? await db.update<ConnectionRow>("mc_connections", was.id, row) : await db.insert<ConnectionRow>("mc_connections", { piece: STAFF_PIECE, ...row });
    await record(req, { action: "integration", text: `Connected ${staff.name} to play ${who.name}` });
    return Response.json(view(staff));
  }
  if (mine.some((c) => c.piece === STAFF_PIECE)) return Response.json({ error: `@${bot.username} plays a staff member. Use another bot for KoreFi.` }, { status: 400 });

  const existing = (await db.select<ConnectionRow>("mc_connections", { piece: "eq.telegram-bot" })).find((c) => c.meta.botId === bot.id);
  const meta = { botId: bot.id, username: bot.username, firstName: bot.first_name };
  const row = existing
    ? await db.update<ConnectionRow>("mc_connections", existing.id, { secret: t, name: `@${bot.username}`, meta: { ...existing.meta, ...meta } })
    : await db.insert<ConnectionRow>("mc_connections", { piece: "telegram-bot", name: `@${bot.username}`, secret: t, meta });
  await record(req, { action: "integration", text: `Connected Telegram bot ${row.name}` });
  return Response.json(view(row));
}, "admin");
