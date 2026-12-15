import { handler, type Params } from "@/lib/moncafe/server/http";
import { skillFlow } from "@/lib/moncafe/server/agents";

export const dynamic = "force-dynamic";

/** A KoreFi agent's flow (e.g. Chargeback recovery): created from its template, published and on, the first time. */
export const POST = handler(async (_req: Request, { params }: Params<"skill">) => {
  const { skill } = await params;
  const f = await skillFlow(skill);
  return f ? Response.json(f) : Response.json({ error: "This agent isn't a live flow yet." }, { status: 404 });
}, "viewer");
