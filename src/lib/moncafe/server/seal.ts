// Things KoreFi hands to a browser and takes back unchanged: readable, but signed, so an edited one is refused. Server only.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// Without GATE_SECRET (a developer's computer) a key made at start-up does: what it signed ends with a restart.
const g = globalThis as unknown as { __kfSealKey?: string };
const key = () => process.env.GATE_SECRET || (g.__kfSealKey ??= randomBytes(32).toString("hex"));
const mac = (kind: string, body: string) => createHmac("sha256", key()).update(`${kind}\n${body}`).digest("base64url");

/** `kind` keeps one use's seals from working for another. */
export const sign = (kind: string, text: string) => mac(kind, text);
export function signed(kind: string, text: string, sig: string): boolean {
  const a = Buffer.from(mac(kind, text));
  const b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function seal(kind: string, value: unknown, ms: number): string {
  const body = Buffer.from(JSON.stringify({ until: Date.now() + ms, value })).toString("base64url");
  return `${body}.${mac(kind, body)}`;
}
/** What was sealed, or null: changed, for another use, or too old. */
export function unseal<T>(kind: string, sealed: string): T | null {
  const [body, sig] = sealed.split(".");
  if (!body || !sig || !signed(kind, body, sig)) return null;
  const { until, value } = JSON.parse(Buffer.from(body, "base64url").toString()) as { until: number; value: T };
  return until > Date.now() ? value : null;
}

// For keys KoreFi keeps in the database (a Gmail account's): unreadable without GATE_SECRET, so a copy of the database isn't enough to use them.
const boxKey = () => createHash("sha256").update(`box\n${key()}`).digest();
export function lock(text: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", boxKey(), iv);
  return Buffer.concat([iv, c.update(text, "utf8"), c.final(), c.getAuthTag()]).toString("base64url");
}
/** Null when it was locked with another GATE_SECRET, or changed. */
export function unlock(locked: string): string | null {
  try {
    const b = Buffer.from(locked, "base64url");
    const d = createDecipheriv("aes-256-gcm", boxKey(), b.subarray(0, 12), { authTagLength: 16 });
    d.setAuthTag(b.subarray(-16));
    return Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
