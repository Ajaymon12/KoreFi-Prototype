import { NextResponse, type NextRequest } from "next/server";
import { GATE_COOKIE, gateEnabled } from "@/lib/gate";
import { OWN_COOKIE } from "@/lib/mvp3/ownAccount";
import { DEMO_ORG } from "@/lib/moncafe/server/org";
import { FULL_COOKIE } from "@/lib/moncafe/people";
import { personOf } from "@/lib/moncafe/server/people";

// Site gate: with DEMO_USERS set (Vercel), every page and API route needs the kf_gate session cookie from /access.
// Named .api.ts so it only exists in the normal build; the static GitHub Pages export never sees it.

const MOVED: Record<string, string> = { "/workflows": "/agents", "/workflows/open": "/agent", "/overview": "/dashboards", "/my-restaurant": "/restaurant" };
const CUSTOMER_PAGES = new Set(["/", "/home", "/agents", "/agent", "/automations", "/drafts", "/dashboards", "/dashboard", "/pnl", "/restaurant", "/integrations", "/settings", "/welcome", "/connect"]);

export default async function proxy(req: NextRequest) {
  if (!gateEnabled()) return NextResponse.next();
  const { pathname, search } = req.nextUrl;
  if (pathname === "/access" || pathname === "/api/access") return NextResponse.next();
  // The old mock login takes any email and opens sample data, so here it's always the real sign-in.
  if (pathname === "/login") return NextResponse.redirect(new URL("/access", req.url));
  // Choosing a password, from a one-time link or to ask for one.
  if (pathname === "/invite" || pathname === "/api/invite" || pathname === "/forgot" || pathname === "/api/access/reset") return NextResponse.next();
  // Agents' web addresses are called by other systems (a POS, Zapier); each checks its own signed key.
  if (pathname.startsWith("/api/moncafe/hooks/")) return NextResponse.next();
  // The hosted clock (Vercel Cron) checks CRON_SECRET itself.
  if (pathname === "/api/moncafe/cron") return NextResponse.next();
  // Claude has no cookie: the connector checks its own sign-in (server/claude/auth). Approving it (/connect) needs ours.
  if (pathname === "/api/mcp" || pathname === "/api/oauth/token" || pathname === "/api/oauth/register") return NextResponse.next();
  // Removed people lose access here. What each role may change is checked by each route (server/http handler).
  const me = await personOf(req.cookies.get(GATE_COOKIE)?.value).catch((e) => (console.error("[gate]", e), null));
  if (me) {
    // Staff only have the phone app. Each API route checks for itself, and none is open to them unless it says so.
    if (me.role === "staff" && pathname !== "/mobile" && !pathname.startsWith("/api/")) return NextResponse.redirect(new URL("/mobile", req.url));
    // A manager on a phone starts in the phone app too, from an invite, signing in or a bookmark. It links to the full workspace.
    if (me.role === "manager" && me.org.id === DEMO_ORG.id && pathname === "/" && /iPhone|Android.+Mobile/.test(req.headers.get("user-agent") ?? "") && !req.cookies.has(FULL_COOKIE)) return NextResponse.redirect(new URL("/mobile", req.url));
    if (pathname.startsWith("/api/")) return NextResponse.next();
    const demo = me.org.id === DEMO_ORG.id;
    // Links from when customers had pages of their own.
    const moved = MOVED[pathname];
    if (moved) {
      const to = new URL(moved, req.url);
      const flow = pathname === "/workflows/open" && req.nextUrl.searchParams.get("id");
      if (flow) for (const [k, v] of [...req.nextUrl.searchParams]) to.searchParams.set(k, k === "id" ? `flow:${v}` : v);
      return NextResponse.redirect(to);
    }
    // KoreFi's own pages. The routes behind them check it too.
    if (!me.team && (pathname === "/admin" || pathname.startsWith("/admin/"))) return NextResponse.redirect(new URL("/", req.url));
    // Customers use the same workspace, plus setup. The rest of the site is the demo's and older versions, on sample data.
    if (!demo && !CUSTOMER_PAGES.has(pathname)) return NextResponse.redirect(new URL("/", req.url));
    const res = NextResponse.next();
    // Which restaurant the workspace opens on (lib/mvp3/ownAccount).
    if (demo) res.cookies.delete(OWN_COOKIE);
    else res.cookies.set(OWN_COOKIE, JSON.stringify({ id: me.org.id, name: me.org.name }), { path: "/", sameSite: "lax" });
    return res;
  }
  if (pathname.startsWith("/api/")) return Response.json({ error: "Sign in required." }, { status: 401 });
  const url = new URL("/access", req.url);
  url.searchParams.set("next", pathname + search);
  return NextResponse.redirect(url);
}

// Skip Next's own files and anything with a file extension (logos, images, fonts).
export const config = { matcher: ["/((?!_next/|favicon.ico|.*\\..*).*)"] };
