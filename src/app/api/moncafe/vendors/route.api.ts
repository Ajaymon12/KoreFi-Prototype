import type { VendorsView } from "@/lib/moncafe/vendors";
import { gmailView } from "@/lib/moncafe/server/gmail";
import { handler } from "@/lib/moncafe/server/http";
import { record, whoIs } from "@/lib/moncafe/server/people";
import { addVendor, listVendors, removeVendor, saveVendor, VendorError } from "@/lib/moncafe/server/vendors";

export const dynamic = "force-dynamic";

/** Each vendor's email, prices and delivery days, and whether orders really go out. */
export const GET = handler(async (req: Request) => {
  const [vendors, { setUp, account }] = await Promise.all([listVendors(), gmailView(req)]);
  return Response.json({ vendors, sending: setUp && !!account && !account.ended } satisfies VendorsView);
});

type Body = { name: string; email: string; prices: Record<string, unknown> | null; delivery?: unknown };
/** Changes the list, for an admin, and logs it. `work` gives back what to log. */
const change = (work: (b: Body, by: string) => Promise<{ text: string; detail?: string }>) =>
  handler(async (req: Request) => {
    const b = (await req.json().catch(() => null)) as { name?: unknown; email?: unknown; prices?: unknown; delivery?: unknown } | null;
    if (typeof b?.name !== "string") return Response.json({ error: "Send the vendor." }, { status: 400 });
    const body: Body = { name: b.name.replace(/\s+/g, " ").trim(), email: typeof b.email === "string" ? b.email.trim() : "", prices: b.prices && typeof b.prices === "object" ? (b.prices as Record<string, unknown>) : null, delivery: b.delivery };
    try {
      await record(req, { action: "restaurant", ...(await work(body, (await whoIs(req))?.name ?? "")) });
    } catch (e) {
      if (e instanceof VendorError) return Response.json({ error: e.message }, { status: 400 });
      throw e;
    }
    return new Response(null, { status: 204 });
  }, "admin");
const goesTo = (email: string) => (email ? `Orders go to ${email}` : "No email");

/** { name, email } */
export const POST = change(async ({ name, email }, by) => (await addVendor(name, email, by), { text: `Added the vendor ${name}`, detail: goesTo(email) }));
/** { name, email, prices, delivery }. An empty email: orders aren't emailed. */
export const PUT = change(async ({ name, email, prices, delivery }, by) => (await saveVendor(name, { email, prices: prices ?? {}, delivery }, by), { text: `Changed the vendor ${name}`, detail: goesTo(email) }));
/** { name } */
export const DELETE = change(async ({ name }) => (await removeVendor(name), { text: `Removed the vendor ${name}` }));
