import { handler } from "@/lib/moncafe/server/http";
import { orderRows } from "@/lib/moncafe/server/payouts";

export const dynamic = "force-dynamic";

/** One week's orders to check, a row each, for the Payout check dashboard's grid. `week`: its Monday. */
export const GET = handler(async (req) => {
  const week = new URL(req.url).searchParams.get("week") ?? "";
  const monday = Date.parse(`${week}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week) || Number.isNaN(monday) || new Date(monday).getUTCDay() !== 1) return Response.json({ error: "Pick a week by its Monday, like 2026-12-07." }, { status: 400 });
  return Response.json(orderRows(week));
});
