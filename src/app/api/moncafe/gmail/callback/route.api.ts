import { finishConnect, GmailError, NONCE_COOKIE } from "@/lib/moncafe/server/gmail";
import { handler } from "@/lib/moncafe/server/http";
import { record, whoIs } from "@/lib/moncafe/server/people";

export const dynamic = "force-dynamic";

/** Back from Google, then on to Integrations → Gmail, which says how it went. */
export const GET = handler(async (req: Request) => {
  const me = (await whoIs(req))!;
  const nonce = req.headers.get("cookie")?.match(new RegExp(`(?:^|;\\s*)${NONCE_COOKIE}=([^;]+)`))?.[1];
  const to = new URLSearchParams({ app: "gmail" });
  try {
    const email = await finishConnect(req, me, nonce);
    await record(req, { action: "integration", text: `Connected Gmail ${email}` });
    to.set("connected", "1");
  } catch (e) {
    if (!(e instanceof GmailError)) console.error("[gmail]", e);
    to.set("problem", e instanceof GmailError ? e.message : "Something went wrong. Try connecting again.");
  }
  return new Response(null, { status: 302, headers: { location: `/integrations?${to}`, "set-cookie": `${NONCE_COOKIE}=; Path=/api/moncafe/gmail; HttpOnly; SameSite=Lax; Max-Age=0` } });
}, "admin");
