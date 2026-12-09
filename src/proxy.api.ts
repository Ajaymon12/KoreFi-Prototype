import { NextResponse, type NextRequest } from "next/server";
import { GATE_COOKIE, gateEnabled, validSession } from "@/lib/gate";

// Site gate: with DEMO_USERS set (Vercel), every page and API route needs the kf_gate session cookie from /access.
// Named .api.ts so it only exists in the normal build; the static GitHub Pages export never sees it.

export default async function proxy(req: NextRequest) {
  if (!gateEnabled()) return NextResponse.next();
  const { pathname, search } = req.nextUrl;
  if (pathname === "/access" || pathname === "/api/access") return NextResponse.next();
  // Agents' web addresses are called by other systems (a POS, Zapier); each checks its own signed key.
  if (pathname.startsWith("/api/moncafe/hooks/")) return NextResponse.next();
  // The hosted clock (Vercel Cron) checks CRON_SECRET itself.
  if (pathname === "/api/moncafe/cron") return NextResponse.next();
  if (await validSession(req.cookies.get(GATE_COOKIE)?.value)) return NextResponse.next();
  if (pathname.startsWith("/api/")) return Response.json({ error: "Sign in required." }, { status: 401 });
  const url = new URL("/access", req.url);
  url.searchParams.set("next", pathname + search);
  return NextResponse.redirect(url);
}

// Skip Next's own files and anything with a file extension (logos, images, fonts).
export const config = { matcher: ["/((?!_next/|favicon.ico|.*\\..*).*)"] };
