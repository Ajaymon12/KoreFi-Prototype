// Notifications on a phone, also while KoreFi is closed: Web Push, through the phone's own service (Apple, Google, Mozilla,
// Microsoft). Free, with no account. The text is encrypted for that phone (RFC 8291), so the service can't read it.
// Our key comes from GATE_SECRET, so there's nothing more to set up; changing that secret makes phones sign up again. Server only.
import { createCipheriv, createECDH, createHash, createPrivateKey, hkdfSync, randomBytes, sign, type ECDH } from "node:crypto";

export type Phone = { endpoint: string; p256dh: string; auth: string };
/** `stock`: the outlet whose stock it opens. `tag`: a newer one with the same tag replaces it. */
export type PushText = { title: string; body: string; tag: string; stock?: string };

// The address comes from the browser, and we call it: only the real services.
const SERVICES = /^(?:fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)*push\.apple\.com|(?:[a-z0-9-]+\.)+notify\.windows\.com)$/;
const b64 = (s: string) => Buffer.from(s, "base64url");
export function phoneFrom(v: unknown): Phone | null {
  const { endpoint, keys } = (v ?? {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  if (typeof endpoint !== "string" || endpoint.length > 1000 || typeof keys?.p256dh !== "string" || typeof keys.auth !== "string") return null;
  if (b64(keys.p256dh).length !== 65 || b64(keys.auth).length !== 16) return null;
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && !u.port && !u.username && SERVICES.test(u.hostname) ? { endpoint, p256dh: keys.p256dh, auth: keys.auth } : null;
  } catch {
    return null;
  }
}

const hkdf = (key: Buffer, salt: Buffer, info: string | Buffer, n: number) => Buffer.from(hkdfSync("sha256", key, salt, info, n));

const g = globalThis as unknown as { __kfPushKey?: string };
function ours(): ECDH {
  const secret = process.env.GATE_SECRET || (g.__kfPushKey ??= randomBytes(32).toString("hex"));
  const key = createECDH("prime256v1");
  key.setPrivateKey(createHash("sha256").update(`push\n${secret}`).digest());
  return key;
}
/** What a phone needs to sign up. */
export const pushKey = () => ours().getPublicKey().toString("base64url");

/** Proves to the push service that it's us. `site`: where to reach whoever runs this. */
function proof(endpoint: string, site: string): string {
  const key = ours();
  const pub = key.getPublicKey();
  const part = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const text = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: site })}`;
  const d = Buffer.concat([Buffer.alloc(32), key.getPrivateKey()]).subarray(-32).toString("base64url");
  const signer = createPrivateKey({ format: "jwk", key: { kty: "EC", crv: "P-256", d, x: pub.subarray(1, 33).toString("base64url"), y: pub.subarray(33).toString("base64url") } });
  return `vapid t=${text}.${sign("sha256", Buffer.from(text), { key: signer, dsaEncoding: "ieee-p1363" }).toString("base64url")}, k=${pub.toString("base64url")}`;
}

/** Encrypted for one phone. `once` and `salt` are new for every message; only the test passes them. */
export function encryptFor(p: Pick<Phone, "p256dh" | "auth">, text: string, once?: ECDH, salt = randomBytes(16)): Buffer {
  if (!once) (once = createECDH("prime256v1")).generateKeys();
  const theirs = b64(p.p256dh);
  const mine = once.getPublicKey();
  const secret = hkdf(once.computeSecret(theirs), b64(p.auth), Buffer.concat([Buffer.from("WebPush: info\0"), theirs, mine]), 32);
  const c = createCipheriv("aes-128-gcm", hkdf(secret, salt, "Content-Encoding: aes128gcm\0", 16), hkdf(secret, salt, "Content-Encoding: nonce\0", 12));
  const body = Buffer.concat([c.update(text, "utf8"), c.update(Buffer.from([2])), c.final(), c.getAuthTag()]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(4096);
  return Buffer.concat([salt, size, Buffer.from([mine.length]), mine, body]);
}

/** "gone": the phone has turned them off, or removed KoreFi. */
export async function push(p: Phone, text: PushText, site: string): Promise<"sent" | "gone" | "failed"> {
  const res = await fetch(p.endpoint, {
    method: "POST",
    headers: { authorization: proof(p.endpoint, site), "content-encoding": "aes128gcm", "content-type": "application/octet-stream", ttl: "43200", urgency: "high" },
    body: new Uint8Array(encryptFor(p, JSON.stringify(text))),
    redirect: "error",
    signal: AbortSignal.timeout(5_000),
  }).catch(() => null);
  if (res?.ok) return "sent";
  if (res?.status === 404 || res?.status === 410) return "gone";
  // Never the address: anyone who has it could try to send to that phone.
  console.warn("[moncafe] notification:", new URL(p.endpoint).hostname, res?.status ?? "no answer");
  return "failed";
}
