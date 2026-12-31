// A customer signs in to the same workspace as everyone else, but it opens on their own restaurant and nothing else.
// proxy.api.ts puts the restaurant's name in this cookie on every page load, so the first render already knows it.
// It only picks what the screen shows: the server decides whose data is read from the login itself.
import type { Account } from "./accounts";

export const OWN_COOKIE = "kf_own";

/** The signed-in customer's restaurant, or null for the demo's people. Browser only. */
export function readOwn(): Account | null {
  try {
    const raw = document.cookie.split(/;\s*/).find((c) => c.startsWith(`${OWN_COOKIE}=`))?.slice(OWN_COOKIE.length + 1);
    const o = raw ? (JSON.parse(decodeURIComponent(raw)) as { id?: string; name?: string }) : null;
    return o?.id && o.name ? { id: o.id, name: o.name, stores: [], stage: "active", home: true, own: true, history: "" } : null;
  } catch {
    return null;
  }
}
