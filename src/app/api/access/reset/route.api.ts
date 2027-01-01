import { after } from "next/server";
import { guard } from "@/lib/moncafe/server/http";
import { forgot } from "@/lib/moncafe/server/links";

export const dynamic = "force-dynamic";

/** "Forgot password": { email }. The answer is the same whether or not the email has a login. */
export async function POST(req: Request) {
  const blocked = guard(req);
  if (blocked) return blocked;
  const { email } = (await req.json().catch(() => ({}))) as { email?: unknown };
  // After answering, so how long it takes doesn't give it away either.
  after(() => forgot(req, email).catch((e) => console.error("[reset]", e instanceof Error ? e.message : e)));
  return Response.json({ ok: true });
}
