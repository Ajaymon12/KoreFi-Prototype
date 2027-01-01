import { handler } from "@/lib/moncafe/server/http";
import { record } from "@/lib/moncafe/server/people";
import { saveBoard, savedBoards } from "@/lib/moncafe/server/boards";
import { isBoardId } from "@/lib/moncafe/boards";

export const dynamic = "force-dynamic";

/** The dashboards built or changed with Kori, for everyone in the restaurant. */
export const GET = handler(async () => Response.json(await savedBoards()));

/** { id, spec } saves one; `spec: null` removes it (Payout check goes back to how it came). */
export const PUT = handler(async (req: Request) => {
  const body = (await req.json().catch(() => ({}))) as { id?: unknown; spec?: unknown };
  const id = String(body.id ?? "");
  if (!isBoardId(id) || body.spec === undefined) return Response.json({ error: "There's no dashboard with that id." }, { status: 400 });
  await saveBoard(id, body.spec);
  const title = (body.spec as { title?: string } | null)?.title;
  await record(req, { action: "restaurant", text: body.spec === null ? "Removed a dashboard" : `Saved the dashboard ${String(title ?? "").slice(0, 60)}` });
  return Response.json({ ok: true });
});
