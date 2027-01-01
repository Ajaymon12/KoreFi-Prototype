import { GmailError, NONCE_COOKIE, startConnect } from "@/lib/moncafe/server/gmail";
import { handler } from "@/lib/moncafe/server/http";
import { whoIs } from "@/lib/moncafe/server/people";

export const dynamic = "force-dynamic";

/** To Google's sign-in page. */
export const GET = handler(async (req: Request) => {
  try {
    const { url, nonce } = startConnect(req, (await whoIs(req))!.email);
    return new Response(null, { status: 302, headers: { location: url, "set-cookie": `${NONCE_COOKIE}=${nonce}; Path=/api/moncafe/gmail; HttpOnly; SameSite=Lax; Max-Age=600${process.env.NODE_ENV === "production" ? "; Secure" : ""}` } });
  } catch (e) {
    if (e instanceof GmailError) return Response.json({ error: e.message }, { status: 400 });
    throw e;
  }
}, "admin");
