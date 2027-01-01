import { handler, type Params } from "@/lib/moncafe/server/http";
import { hookPath } from "@/lib/moncafe/server/events";

export const dynamic = "force-dynamic";

/** The flow's private web address (When a Web Request Arrives), for the step panel to show and copy. Anyone who has it can start the flow, so not for viewers. */
export const GET = handler(async (_req: Request, { params }: Params<"id">) => Response.json({ path: hookPath((await params).id) }), "editor");
