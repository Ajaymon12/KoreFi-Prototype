import type { ShiftRef } from "@/lib/moncafe/server/cover";
import { handler } from "@/lib/moncafe/server/http";
import { whoCanTake } from "@/lib/moncafe/server/invites";

export const dynamic = "force-dynamic";

/** Who can take a shift, within the rules. Changes nothing. */
export const POST = handler(async (req) => {
  const { week, shift } = (await req.json().catch(() => ({}))) as { week?: string; shift?: ShiftRef };
  if (!week || !shift) return Response.json({ error: "Which shift?" }, { status: 400 });
  return Response.json(await whoCanTake(week, shift));
}, "viewer");
