// The sign-in cookie. Server only.
import { GATE_COOKIE, GATE_MAX_AGE } from "@/lib/gate";

/** "" signs out. */
export const sessionCookie = (value: string) => `${GATE_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${value ? GATE_MAX_AGE : 0}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;
