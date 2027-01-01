// The sign-in cookie. Server only.
import { GATE_COOKIE, GATE_MAX_AGE } from "@/lib/gate";
import { ownCookie } from "@/lib/mvp3/ownAccount";
import { DEMO_ORG, type Org } from "./org";

/** "" signs out. */
const sessionCookie = (value: string) => `${GATE_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${value ? GATE_MAX_AGE : 0}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;

/** Signing in: the session, and which restaurant the workspace opens on. */
export const signedIn = (session: string, org: Org) => cookies(sessionCookie(session), ownCookie(org.id === DEMO_ORG.id ? null : org));
export const signedOut = () => cookies(sessionCookie(""), ownCookie(null));

const cookies = (...all: string[]) => {
  const h = new Headers();
  for (const c of all) h.append("set-cookie", c);
  return h;
};
