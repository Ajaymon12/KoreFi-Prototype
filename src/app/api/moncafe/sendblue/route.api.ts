import { handler } from "@/lib/moncafe/server/http";
import { record } from "@/lib/moncafe/server/people";
import { connectSendblue, sendblueNumber } from "@/lib/moncafe/server/sendblue";
import { phoneView } from "@/lib/moncafe/server/phoneView";

export const dynamic = "force-dynamic";

/** Integrations → Sendblue. */
export const GET = handler(async () => {
  const number = await sendblueNumber();
  return Response.json(await phoneView("sendblue", !!number, number ?? ""));
});

/** Connects the restaurant's own account: { keyId, secret, from, to }. Sends `to` a test message first. */
export const POST = handler(async (req: Request) => {
  const number = await connectSendblue(((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>);
  await record(req, { action: "integration", text: "Connected Sendblue", detail: number });
  return Response.json({ number });
}, "admin");
