import { handler } from "@/lib/moncafe/server/http";
import { record } from "@/lib/moncafe/server/people";
import { getCosts, rerunPnl, setCosts, type Costs } from "@/lib/moncafe/server/costs";

export const dynamic = "force-dynamic";

/** Mon' Cafe's food and staff cost settings (kept in the Daily P&L agent; also set from Telegram). */
export const GET = handler(async () => Response.json(await getCosts()));

export const PUT = handler(async (req: Request) => {
  const body = (await req.json().catch(() => ({}))) as Partial<Costs>;
  const patch: Partial<Costs> = {};
  const food = Number(body.food?.value);
  if (body.food) {
    if (!(food > 0 && food < 100)) return Response.json({ error: "Food & drink must be between 1 and 99% of sales." }, { status: 400 });
    patch.food = { mode: "pct", value: food };
  }
  if (body.staff) {
    const v = Number(body.staff.value);
    const mode = body.staff.mode === "month" ? "month" : "pct";
    if (!(v > 0) || (mode === "pct" && v >= 100)) return Response.json({ error: "Staff must be 1–99% of sales or an amount above $0." }, { status: 400 });
    patch.staff = { mode, value: v };
  }
  const { before, after } = await setCosts(patch);
  // Changed on the P&L page: rebuild the Daily P&L with it too (it also messages Telegram, like a Telegram change).
  if (JSON.stringify(before) !== JSON.stringify(after)) await record(req, { action: "restaurant", text: "Changed the food and staff costs" });
  if (JSON.stringify(before) !== JSON.stringify(after)) await rerunPnl();
  return Response.json(after);
});
