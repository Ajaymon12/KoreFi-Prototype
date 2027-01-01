import { handler } from "@/lib/moncafe/server/http";
import { ordersToCheck } from "@/lib/moncafe/server/payouts";

export const dynamic = "force-dynamic";

/** The Payout reconciliation agent's orders to check last week, as an Excel file. */
export const GET = handler(async () => {
  const f = ordersToCheck();
  if (!f) return Response.json({ error: "Every order checked out last week, so there's no list." }, { status: 404 });
  return new Response(Buffer.from(f.bytes), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${f.name}"` } });
});
