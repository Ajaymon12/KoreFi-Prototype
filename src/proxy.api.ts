import { NextResponse, type NextRequest } from "next/server";
import { GATE_COOKIE, gateEnabled } from "@/lib/gate";
import { DEMO_ORG } from "@/lib/moncafe/server/org";
import { FULL_COOKIE } from "@/lib/moncafe/people";
import { personOf } from "@/lib/moncafe/server/people";

// Site gate: with DEMO_USERS set (Vercel), every page and API route needs the kf_gate session cookie from /access.
// Named .api.ts so it only exists in the normal build; the static GitHub Pages export never sees it.

export default async function proxy(req: NextRequest) {
  if (!gateEnabled()) return NextResponse.next();
  const { pathname, search } = req.nextUrl;
  if (pathname === "/access" || pathname === "/api/access") return NextResponse.next();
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
    // The demo's own are under Agents.
    if (me.org.id === DEMO_ORG.id && pathname.startsWith("/workflows")) return NextResponse.redirect(new URL("/agents", req.url));
    if (me.org.id === DEMO_ORG.id && pathname === "/overview") return NextResponse.redirect(new URL("/dashboards", req.url));
    if (me.team || pathname.startsWith("/api/")) return NextResponse.next();
    // KoreFi's own pages. The routes behind them check it too.
    if (pathname === "/admin" || pathname.startsWith("/admin/")) return NextResponse.redirect(new URL("/", req.url));
    // The workspace shows the demo's restaurants, so a customer has pages of their own: setup, a dashboard and their workflows.
    const own = pathname === "/welcome" || pathname === "/connect" || pathname === "/overview" || pathname === "/workflows" || pathname.startsWith("/workflows/");
    if (me.org.id !== DEMO_ORG.id && !own) return NextResponse.redirect(new URL("/welcome", req.url));
    return NextResponse.next();
  }
  if (pathname.startsWith("/api/")) return Response.json({ error: "Sign in required." }, { status: 401 });
  const url = new URL("/access", req.url);
  url.searchParams.set("next", pathname + search);
  return NextResponse.redirect(url);
}

// Skip Next's own files and anything with a file extension (logos, images, fonts).
export const config = { matcher: ["/((?!_next/|favicon.ico|.*\\..*).*)"] };
