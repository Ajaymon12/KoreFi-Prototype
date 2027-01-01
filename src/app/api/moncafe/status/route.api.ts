import { dbConfigured, everyOrg } from "@/lib/moncafe/server/db";
import { aiConfigured, aiModel } from "@/lib/moncafe/server/ai";
import { chatModels } from "@/lib/moncafe/server/chatModels";
import { engineRunning, startEngine } from "@/lib/moncafe/server/scheduler";
import type { StatusView } from "@/lib/moncafe/pieces";

export const dynamic = "force-dynamic";

/** What's set up: Supabase (and its tables), the OpenCode key, and whether the engine's clock is running. */
export async function GET() {
  startEngine(); // in case the server started before .env.local was filled in
  let dbError: string | undefined;
  if (dbConfigured()) {
    try {
      await everyOrg.select("mc_runs", { select: "org", limit: "1" });
      await everyOrg.select("mc_orgs", { select: "id", limit: "1" });
    } catch (e) {
      dbError = e instanceof Error ? e.message : String(e);
    }
  }
  const s: StatusView = { db: dbConfigured() && !dbError, dbError, ai: aiConfigured(), model: aiModel(), chatModels: chatModels(), engine: engineRunning() };
  return Response.json(s);
}
