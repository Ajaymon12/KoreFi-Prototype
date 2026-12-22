// Emails from KoreFi itself to the people who use it: invites and password links. Through Resend, like server/email, but
// separate from it on purpose: that one is the demo's supplier orders and goes to a test inbox. Server only.
//
//   RESEND_API_KEY     from resend.com → API Keys
//   KOREFI_EMAIL_FROM  e.g. "KoreFi <hello@yourdomain.com>", on a domain verified in Resend. Without it nothing is
//                      emailed and the person inviting gets the link to send themselves.
//   APP_URL            the site's address, e.g. https://app.yourdomain.com, for the links

import { apiFetch } from "./apiCalls";

const key = () => process.env.RESEND_API_KEY?.trim();
const from = () => process.env.KOREFI_EMAIL_FROM?.trim();
export const mailConfigured = () => !!key() && !!from();

/**
 * The address links are made with. Never just what the request says it came to: someone could ask for another person's
 * password link with a made-up host and have KoreFi email a link to their own site. Null when it isn't known.
 */
export function siteUrl(req: Request): string | null {
  const set = process.env.APP_URL?.trim().replace(/\/+$/, "");
  if (set) return set;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  const host = req.headers.get("host") ?? "";
  return /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) ? `http://${host}` : null;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** One short message with one button, as HTML and as plain text. Throws when it isn't sent. */
export async function sendLinkEmail(m: { to: string; subject: string; title: string; text: string; button: string; url: string; foot: string }): Promise<void> {
  if (!mailConfigured()) throw new Error("KoreFi's email isn't set up yet.");
  const p = "margin:0 0 20px;font-size:15px;line-height:22px;color:#4a4a4a";
  const html = `<!doctype html><html><body style="margin:0;padding:32px 16px;background:#f6f5f3;font-family:Arial,Helvetica,sans-serif"><div style="max-width:480px;margin:0 auto;padding:32px;background:#ffffff;border-radius:12px"><p style="margin:0 0 24px;font-size:17px;font-weight:bold;color:#1a1a1a">KoreFi</p><h1 style="margin:0 0 12px;font-size:22px;line-height:28px;color:#1a1a1a">${esc(m.title)}</h1><p style="${p}">${esc(m.text)}</p><p style="margin:0 0 24px"><a href="${esc(m.url)}" style="display:inline-block;padding:12px 20px;background:#1a1a1a;color:#ffffff;border-radius:8px;font-size:15px;text-decoration:none">${esc(m.button)}</a></p><p style="margin:0;font-size:13px;line-height:19px;color:#767676">${esc(m.foot)}</p></div></body></html>`;
  const res = await apiFetch({ service: "resend", op: "Send an invite or password link" }, "https://api.resend.com/emails", {
    method: "POST",
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key()}` },
    body: JSON.stringify({ from: from(), to: [m.to], subject: m.subject, html, text: `${m.title}\n\n${m.text}\n\n${m.button}: ${m.url}\n\n${m.foot}` }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${((await res.json().catch(() => ({}))) as { message?: string }).message ?? "refused it"}`);
}
