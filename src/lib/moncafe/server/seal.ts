// Things KoreFi hands to a browser and takes back unchanged: readable, but signed, so an edited one is refused. Server only.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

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
