import { allows, namesText, worksAt } from "@/lib/moncafe/people";
import { emailManagers } from "@/lib/moncafe/server/countEmail";
import { emptyCountSheet, finalCountSheet, liveCountSheet, updateCountSheet } from "@/lib/moncafe/server/countSheet";
import { dbConfigured } from "@/lib/moncafe/server/db";
import { fail } from "@/lib/moncafe/server/http";
import type { StockCount } from "@/lib/moncafe/server/inventory";
import { messageIn } from "@/lib/moncafe/orderMessage";
import { withOrg } from "@/lib/moncafe/server/org";
import { listPeople, whoIs } from "@/lib/moncafe/server/people";
import { tellManagers } from "@/lib/moncafe/server/phones";
import { practiceGuard } from "@/lib/moncafe/server/practice";
import { unseal } from "@/lib/moncafe/server/seal";
import { siteUrl } from "@/lib/moncafe/server/mail";
import { siteOf } from "@/lib/moncafe/server/site";
import { approveOrder, clearStock, OrderError, orderEmailed, priced, shareCount, stockNow } from "@/lib/moncafe/server/stock";
import { emailOrder } from "@/lib/moncafe/server/vendors";

export const dynamic = "force-dynamic";

/** The stock at the outlets this manager works with. Not for staff. */
export async function GET(req: Request) {
  const blocked = await practiceGuard(req);
  if (blocked) return blocked;
  try {
    const me = (await whoIs(req))!;
    if (!allows(me, "viewer")) return Response.json({ error: "Only managers can see the stock." }, { status: 403 });
    return Response.json({ outlets: await withOrg(me.org, async () => priced(await stockNow(me.outlets))) });
  } catch (e) {
    return fail(e);
  }
}

/** Shares a count with the manager and updates the stock. A form with `state`: the count, sealed by count-call, so its numbers are the ones KoreFi wrote down.
 *  `only`: "sheet" puts a finished count in the Google Sheet and stops there: no stock is changed and nobody is told. "live" does the same for a count still going on. */
export async function POST(req: Request) {
  const blocked = await practiceGuard(req);
  if (blocked) return blocked;
  try {
    const me = (await whoIs(req))!;
    const f = await req.formData();
    const c = unseal<StockCount>("count", String(f.get("state") ?? ""));
    if (!c) return Response.json({ error: "That count has ended. Start a new one.", over: true }, { status: 404 });
    if (me.outlets.length && !me.outlets.includes(c.outlet)) return Response.json({ error: `You don't work at ${c.outlet}.` }, { status: 403 });
    if (!c.items.some((i) => i.key in c.counts || i.key in (c.na ?? {}))) return Response.json({ error: "Nothing is counted yet." }, { status: 400 });
    // A staff member's own name. Anyone else is practising as the person in the count.
    const by = me.role === "staff" ? me.name : c.person;
    if (f.get("only") === "live") return Response.json({ sheet: await withOrg(me.org, () => liveCountSheet(c, by, new Date())) });
    if (f.get("only") === "sheet") return Response.json({ sheet: await withOrg(me.org, () => finalCountSheet(c, by, new Date())) });
    const { at, to, sheet } = await withOrg(me.org, async () => {
      // With when an order would arrive: the alert and the email say what to order.
      const [stock] = await priced([await shareCount(c, by, new Date())]);
      // Who can see it now, by name. The count is saved either way.
      const managers = !dbConfigured() ? Promise.resolve([]) : listPeople().then((all) => all.filter((p) => p.role === "manager" && worksAt(p, stock.outlet)).map((p) => p.name.split(" ")[0]), () => []);
      const [names, sheet] = await Promise.all([managers, updateCountSheet(stock.outlet), tellManagers(stock, me, siteOf(req)), emailManagers(stock, me, siteUrl(req))]);
      return { at: stock.at, to: names.length > 3 ? "your managers" : namesText(names), sheet };
    });
    return Response.json({ at, to, sheet });
  } catch (e) {
    return fail(e);
  }
}

/** Starts practice again: { outlets }. Their counts and approvals are forgotten, and the Google Sheet is emptied. Only outlets this person works at. */
export async function DELETE(req: Request) {
  const blocked = await practiceGuard(req);
  if (blocked) return blocked;
  try {
    const me = (await whoIs(req))!;
    const b = (await req.json().catch(() => null)) as { outlets?: unknown } | null;
    const asked = Array.isArray(b?.outlets) ? [...new Set(b.outlets.filter((o): o is string => typeof o === "string" && !!o && o.length <= 60))].slice(0, 60) : [];
    const outlets = asked.filter((o) => worksAt(me, o));
    if (!outlets.length) return Response.json({ error: "You don't work at that outlet." }, { status: 403 });
    const sheet = await withOrg(me.org, async () => {
      const counted = (await stockNow(outlets)).map((s) => s.outlet);
      // A final count that was never shared is only in the sheet: practice counts are at one outlet, Hyde Park unless they work elsewhere.
      const practice = outlets.length === 1 ? outlets : outlets.filter((o) => o === "Hyde Park");
      // The sheet first: if it can't be reached, everything stays and they can try again.
      const sheet = await emptyCountSheet([...new Set([...practice, ...counted])]);
      if (sheet !== "failed") await clearStock(counted);
      return sheet;
    });
    return Response.json({ sheet });
  } catch (e) {
    return fail(e);
  }
}

/** A manager approves the order from a count: { outlet, id, at, cases, message, supplier }. It's saved, then emailed to the supplier if their address is saved and Gmail is connected. Sent again for an approved order: tries an email that failed once more. */
export async function PUT(req: Request) {
  const blocked = await practiceGuard(req);
  if (blocked) return blocked;
  try {
    const me = (await whoIs(req))!;
    if (!allows(me, "editor")) return Response.json({ error: "Only managers can approve an order." }, { status: 403 });
    const b = (await req.json().catch(() => null)) as { outlet?: unknown; id?: unknown; at?: unknown; cases?: unknown; message?: unknown; supplier?: unknown } | null;
    if (!b || typeof b.outlet !== "string" || typeof b.id !== "string" || typeof b.at !== "string" || !b.cases || typeof b.cases !== "object") return Response.json({ error: "Send the count and the amounts." }, { status: 400 });
    const { outlet, id, at } = b;
    const message = messageIn(b.message);
    if (b.message != null && !message) return Response.json({ error: "Write a subject and a message, and keep them short." }, { status: 400 });
    const cases = b.cases as Record<string, unknown>;
    if (!worksAt(me, outlet)) return Response.json({ error: `You don't work at ${outlet}.` }, { status: 403 });
    return Response.json(
      await withOrg(me.org, async () => {
        const now = new Date();
        const stock = await approveOrder(outlet, { id, at, cases, message, supplier: typeof b.supplier === "string" && b.supplier ? b.supplier : undefined }, me.name || "Manager", now);
        // Someone else may have approved it first: theirs is the one that counts.
        const order = stock.order!;
        const mine = order.at === now.toISOString();
        const send = async () => {
          const email = mine || order.email?.ok === false ? await emailOrder(outlet, order) : null;
          if (!email) return stock;
          // It went or it didn't: not being able to note that doesn't change it.
          return orderEmailed(outlet, order.at, email).catch(() => ({ ...stock, order: { ...order, email } }));
        };
        const [sheet, after] = await Promise.all([updateCountSheet(outlet), send()]);
        return { stock: (await priced([after]))[0], mine, sheet };
      }),
    );
  } catch (e) {
    if (e instanceof OrderError) return Response.json({ error: e.message }, { status: 409 });
    return fail(e);
  }
}
