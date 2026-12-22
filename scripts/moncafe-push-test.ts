// Notifications on a phone (server/push): the encryption against the standard's own example, who may be called, and our signature.
//   npx tsx scripts/moncafe-push-test.ts
import assert from "node:assert/strict";
import { createECDH, createPublicKey, verify } from "node:crypto";
import { encryptFor, phoneFrom, push, pushKey } from "../src/lib/moncafe/server/push";

process.env.GATE_SECRET = "test-only";
async function main() {
  // RFC 8291, section 5.
  const once = createECDH("prime256v1");
  once.setPrivateKey(Buffer.from("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", "base64url"));
  const p256dh = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
  const auth = "BTBZMqHH6r4Tts7J_aSIgg";
  assert.equal(
    encryptFor({ p256dh, auth }, "When I grow up, I want to be a watermelon", once, Buffer.from("DGv6ra1nlYgDCS1FRnbzlw", "base64url")).toString("base64url"),
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
  );
  const from = (endpoint: string) => phoneFrom({ endpoint, keys: { p256dh, auth } });
  for (const ok of ["https://fcm.googleapis.com/fcm/send/x", "https://web.push.apple.com/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://wns2-by3p.notify.windows.com/w/?token=x"]) assert.ok(from(ok), ok);
  for (const no of ["http://fcm.googleapis.com/x", "https://localhost/x", "https://169.254.169.254/x", "https://fcm.googleapis.com.evil.test/x", "https://evilpush.apple.com/x", "https://fcm.googleapis.com:444/x", "https://a@fcm.googleapis.com/x", "x"]) assert.equal(from(no), null, no);
  assert.equal(phoneFrom({ endpoint: "https://web.push.apple.com/x", keys: { p256dh: "AA", auth } }), null);

  let status = 201;
  let sent: { url: string; headers: Record<string, string> } | undefined;
  globalThis.fetch = (async (url: string, init: { headers: Record<string, string> }) => ((sent = { url, headers: init.headers }), new Response(null, { status }))) as never;
  const phone = from("https://web.push.apple.com/abc")!;
  assert.equal(await push(phone, { title: "a", body: "b", tag: "c" }, "https://korefi.test"), "sent");
  const [, jwt, k] = sent!.headers.authorization.match(/^vapid t=(.+), k=(.+)$/)!;
  assert.equal(k, pushKey());
  const raw = Buffer.from(k, "base64url");
  const [h, b, sig] = jwt.split(".");
  const key = createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: raw.subarray(1, 33).toString("base64url"), y: raw.subarray(33).toString("base64url") } });
  assert.ok(verify("sha256", Buffer.from(`${h}.${b}`), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url")), "our signature");
  const said = JSON.parse(Buffer.from(b, "base64url").toString());
  assert.deepEqual([said.aud, said.sub], ["https://web.push.apple.com", "https://korefi.test"]);
  status = 410;
  assert.equal(await push(phone, { title: "a", body: "b", tag: "c" }, "https://korefi.test"), "gone");
  console.warn = () => {};
  status = 500;
  assert.equal(await push(phone, { title: "a", body: "b", tag: "c" }, "https://korefi.test"), "failed");
  console.log("✓ notifications: encrypted as the standard says, signed, and only to real push services");
}
main().then(() => process.exit(0), (e) => (console.error(e), process.exit(1)));
