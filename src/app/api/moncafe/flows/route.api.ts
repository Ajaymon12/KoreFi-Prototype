import { db } from "@/lib/moncafe/server/db";
import { handler } from "@/lib/moncafe/server/http";
import { TEMPLATES, fromSteps } from "@/lib/moncafe/pieces";
import type { FlowRow } from "@/lib/moncafe/server/engine";

export const dynamic = "force-dynamic";

export const GET = handler(async () => {
  const rows = await db.select<FlowRow>("mc_flows", { org: "eq.moncafe", order: "updated_at.desc" });
  return Response.json(rows);
});

/** New flow from a starter template (off until the owner turns it on). */
export const POST = handler(async (req: Request) => {
  const { templateId } = (await req.json().catch(() => ({}))) as { templateId?: string };
  const t = TEMPLATES.find((x) => x.id === templateId) ?? TEMPLATES[TEMPLATES.length - 1];
  const row = await db.insert<FlowRow>("mc_flows", { org: "moncafe", name: t.id === "blank" ? "Untitled flow" : t.name, enabled: false, definition: fromSteps(t.steps), state: t.skillId ? { skillId: t.skillId } : {} });
  return Response.json(row);
});
