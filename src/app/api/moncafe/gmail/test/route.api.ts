import { GmailError, gmailView, sendGmail } from "@/lib/moncafe/server/gmail";
import { handler } from "@/lib/moncafe/server/http";

export const dynamic = "force-dynamic";

/** A real email from the connected account to itself. */
export const POST = handler(async (req: Request) => {
  const { account } = await gmailView(req);
  if (!account) return Response.json({ error: "Connect Gmail first." }, { status: 400 });
  const text = "KoreFi can send email from this account. Managers will get stock counts from here.";
  try {
    await sendGmail({ to: [account.email], subject: "KoreFi test email", text, html: `<p style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:22px">${text}</p>` }, "Test email");
    return Response.json({ to: account.email });
  } catch (e) {
    if (e instanceof GmailError) return Response.json({ error: e.message }, { status: 400 });
    throw e;
  }
}, "admin");
