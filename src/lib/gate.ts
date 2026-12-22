// Site gate for the shared demo (Vercel). One login per manager, set in the DEMO_USERS env var:
//   DEMO_USERS="anna@x.com:password1,ben@x.com:password2"
// Those logins are admins; they add everyone else in Settings → Users and access (lib/moncafe/server/people).
// GATE_SECRET signs the session cookie. With DEMO_USERS unset the gate is off, so `npm run dev` stays open.
// Uses Web Crypto only, so it runs in proxy.api.ts and in route handlers.

export const GATE_COOKIE = "kf_gate";
export const GATE_MAX_AGE = 60 * 60 * 24 * 7; // 7 days, in seconds

export const gateUsers = (): Map<string, string> => {
  const map = new Map<string, string>();
  for (const part of (process.env.DEMO_USERS ?? "").split(",")) {
    const i = part.indexOf(":");
    if (i > 0) map.set(part.slice(0, i).trim().toLowerCase(), part.slice(i + 1).trim());
  }
  return map;
};

export const gateEnabled = () => gateUsers().size > 0;

const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

async function sign(payload: string): Promise<string> {
  const secret = process.env.GATE_SECRET;
  if (!secret) throw new Error("GATE_SECRET is not set");
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(payload)));
}

/** Constant-time string compare. */
export function same(a: string, b: string): boolean {
  const x = enc.encode(a), y = enc.encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}

export async function makeSession(email: string): Promise<string> {
  const payload = `${email}|${Math.floor(Date.now() / 1000) + GATE_MAX_AGE}`;
  return `${payload}|${await sign(payload)}`;
}

/** The signed-in email and when they signed in (ms), if the cookie is ours and hasn't expired. Whether that person still
 *  has access is server/people personOf's to say. */
export async function readSession(token: string | undefined): Promise<{ email: string; issued: number } | null> {
  if (!token || !process.env.GATE_SECRET) return null;
  const i = token.lastIndexOf("|");
  if (i < 0) return null;
  const payload = token.slice(0, i);
  const [email, exp] = payload.split("|");
  if (!same(token.slice(i + 1), await sign(payload)) || !(Number(exp) > Date.now() / 1000)) return null;
  return { email, issued: (Number(exp) - GATE_MAX_AGE) * 1000 };
}

/** Only same-site paths, so the ?next= parameter can't send anyone elsewhere. */
export const safeNext = (n: string | null | undefined) => (n && n.startsWith("/") && !n.startsWith("//") ? n : "/");
