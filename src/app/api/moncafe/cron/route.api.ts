import { timingSafeEqual } from "node:crypto";
import { dbConfigured } from "@/lib/moncafe/server/db";
import { fail } from "@/lib/moncafe/server/http";
import { tickOnce } from "@/lib/moncafe/server/scheduler";

export const dynamic = "force-dynamic";
/** Long enough for the runs a tick starts to finish (Vercel's limit applies). */
export const maxDuration = 60;

/**
 * The engine's clock on a host with no long-running server (Vercel): a cron calls this every minute and it does
 * one tick (due schedules, catch-ups, Telegram, figure checks, paused runs), then waits for the runs it started.
 * Locally the clock in instrumentation.ts does this every 10 seconds instead.
 *
 * Needs CRON_SECRET, sent as `Authorization: Bearer <secret>` (what Vercel Cron sends) or `x-cron-secret`.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET ?? "";
  if (!secret) return Response.json({ error: "Set CRON_SECRET to use the hosted clock." }, { status: 503 });
  const given = Buffer.from(req.headers.get("x-cron-secret") ?? (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, ""));
  const want = Buffer.from(secret);
  if (given.length !== want.length || !timingSafeEqual(given, want)) return Response.json({ error: "Wrong secret." }, { status: 401 });
  if (!dbConfigured()) return Response.json({ error: "Supabase isn't set up." }, { status: 503 });
  try {
    const t0 = Date.now();
    await tickOnce();
    return Response.json({ ok: true, ms: Date.now() - t0 });
  } catch (e) {
    return fail(e);
  }
}
