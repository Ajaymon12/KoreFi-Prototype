// Real email for the Inventory agent's supplier orders, through Resend's HTTP API (no package). Server only.
//
// .env.local:
//   RESEND_API_KEY           from resend.com → API Keys
//   MONCAFE_ORDER_EMAIL_TO   where every order goes in the demo (the presenter's inbox), never the real supplier
//   ORDER_EMAIL_FROM         optional, e.g. "Mon' Cafe orders <orders@yourdomain.com>" once a domain is verified.
//                            Without it Resend's test sender is used, which only delivers to the Resend account's own email.

import { apiFetch } from "./apiCalls";
import { isDemoOrg, restaurantName } from "./org";

export const emailConfigured = () => isDemoOrg() && !!process.env.RESEND_API_KEY?.trim() && !!orderInbox();
/** The demo inbox every supplier order goes to. */
export const orderInbox = () => (isDemoOrg() && process.env.MONCAFE_ORDER_EMAIL_TO?.trim()) || "";

export async function sendEmail(m: { to: string; subject: string; text: string; fromName?: string }): Promise<{ id: string }> {
  if (!isDemoOrg()) throw new Error("Supplier emails aren't set up for this restaurant yet.");
  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) throw new Error("Email isn't set up: add RESEND_API_KEY to .env.local.");
  const from = process.env.ORDER_EMAIL_FROM?.trim() || `${m.fromName ?? `${restaurantName()} orders`} <onboarding@resend.dev>`;
  const res = await apiFetch({ service: "resend", op: "Send a supplier order" }, "https://api.resend.com/emails", {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ from, to: [m.to], subject: m.subject, text: m.text }),
  });
  const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
  if (!res.ok) throw new Error(`Email not sent (${res.status}): ${body.message ?? "Resend refused it"}`);
  return { id: body.id ?? "" };
}
