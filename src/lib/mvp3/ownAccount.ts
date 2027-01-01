// A customer signs in to the same workspace as everyone else, but it opens on their own restaurant and nothing else.
// Signing in puts the restaurant's name in this cookie, so the first render already knows it. proxy.api.ts sets it again on
// page loads, but not reliably: a page the browser already has comes back as "unchanged" (304), without the cookie. So
// AccountProvider also checks it against the login itself.
// It only picks what the screen shows: the server decides whose data is read from the login itself.
import type { Account } from "./accounts";
import { GATE_MAX_AGE } from "@/lib/gate";
import { asset } from "@/lib/asset";

export const OWN_COOKIE = "kf_own";

/** The cookie for a customer's restaurant, kept as long as their sign-in. null clears it (the demo's people, signing out). */
export const ownCookie = (org: { id: string; name: string } | null) =>
  `${OWN_COOKIE}=${org ? encodeURIComponent(JSON.stringify({ id: org.id, name: org.name })) : ""}; Path=/; SameSite=Lax; Max-Age=${org ? GATE_MAX_AGE : 0}`;

/** Customers' logos, by restaurant name. Anyone else gets their initials. */
const LOGOS: Record<string, string> = { "taco pros": "/logos/tacopros.svg" };
const logoOf = (name: string) => LOGOS[name.trim().toLowerCase()];

/** The signed-in customer's restaurant, or null for the demo's people. Browser only. */
export function readOwn(): Account | null {
  try {
    const raw = document.cookie.split(/;\s*/).find((c) => c.startsWith(`${OWN_COOKIE}=`))?.slice(OWN_COOKIE.length + 1);
    const o = raw ? (JSON.parse(decodeURIComponent(raw)) as { id?: string; name?: string }) : null;
    return o?.id && o.name ? { id: o.id, name: o.name, ...(logoOf(o.name) && { logo: asset(logoOf(o.name)) }), stores: [], stage: "active", home: true, own: true, history: "" } : null;
  } catch {
    return null;
  }
}
