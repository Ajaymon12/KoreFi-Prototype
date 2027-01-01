// The email an outlet's managers get when staff share a count, from the restaurant's connected Gmail (server/gmail). Server only.
import type { Me } from "../people";
import { worksAt } from "../people";
import { casesText, orderLines, whyText } from "../managerPractice";
import { isLowLine, stockAmount, type OutletStock, type StockLine } from "../stock";
import { tzOr } from "../time";
import { dbConfigured } from "./db";
import { sendGmail, type Mail } from "./gmail";
import { getKnowledge } from "./knowledge";
import { listPeople } from "./people";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const amount = (i: StockLine) => (i.count == null ? (i.na ? "Not today" : "Not counted") : stockAmount(i, i.count));

/** What's low first, then what to order, then the whole count. */
export function countEmail(s: OutletStock, site: string | null, tz: string): Omit<Mail, "to"> {
  const low = s.items.filter(isLowLine);
  const lowText = low.length ? `${low.length} ${low.length === 1 ? "item is" : "items are"} low` : "nothing is low";
  const at = new Date(s.at).toLocaleString("en-US", { timeZone: tz, weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).replace(/\u202f/g, " ");
  const intro = `${s.by} counted ${s.counted} of ${s.items.length} items at ${s.outlet} on ${at}.`;
  const order = orderLines(s).filter((l) => l.cases);
  const next = order.length ? "Check the order in KoreFi" : "See the stock in KoreFi";
  const link = site && `${site}/mobile?stock=${encodeURIComponent(s.outlet)}`;
  const older = (i: StockLine) => (i.count != null && i.at !== s.at ? " (from an earlier count)" : "");
  const text = [intro, low.length ? `Low:\n${low.map((i) => `- ${i.name}: ${amount(i)}, minimum ${i.grams ? stockAmount(i, i.low!) : i.low}${older(i)}`).join("\n")}` : "Nothing is low.", ...(order.length ? [`Suggested order, for a manager to approve:\n${order.map((l) => `- ${l.line.name}: ${casesText(l, l.cases)}. ${whyText(l)}`).join("\n")}`] : []), ...(s.notes.length ? [`Notes from staff:\n${s.notes.map((n) => `- ${n}`).join("\n")}`] : []), `The whole count:\n${s.items.map((i) => `- ${i.name}: ${amount(i)}${older(i)}`).join("\n")}`, ...(link ? [`${next}: ${link}`] : [])].join("\n\n");
  const h = (t: string) => `<h2 style="margin:24px 0 8px;font-size:16px;line-height:22px;color:#1a1a1a">${t}</h2>`;
  const cell = "padding:8px 0;border-bottom:1px solid #e9e5e2;font-size:15px;line-height:21px;color:#1a1a1a";
  const table = (rows: string[][]) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows.map(([a, b]) => `<tr><td style="${cell}">${esc(a)}</td><td align="right" style="${cell}">${esc(b)}</td></tr>`).join("")}</table>`;
  const html = `<!doctype html><html><body style="margin:0;padding:24px 12px;background:#f6f5f3;font-family:Arial,Helvetica,sans-serif"><div style="max-width:520px;margin:0 auto;padding:28px;background:#ffffff;border-radius:12px"><h1 style="margin:0 0 8px;font-size:21px;line-height:28px;color:#1a1a1a">${esc(s.outlet)}: ${lowText}</h1><p style="margin:0;font-size:15px;line-height:22px;color:#4a4a4a">${esc(intro)}</p>${low.length ? h("Low") + table(low.map((i) => [i.name, `${amount(i)}, minimum ${i.grams ? stockAmount(i, i.low!) : i.low}${older(i)}`])) : ""}${order.length ? h("Suggested order") + table(order.map((l) => [l.line.name, casesText(l, l.cases)])) : ""}${s.notes.length ? h("Notes from staff") + s.notes.map((n) => `<p style="margin:0 0 4px;font-size:15px;line-height:22px;color:#1a1a1a">${esc(n)}</p>`).join("") : ""}${link ? `<p style="margin:24px 0 0"><a href="${esc(link)}" style="display:inline-block;padding:12px 20px;background:#1a1a1a;color:#ffffff;border-radius:8px;font-size:15px;text-decoration:none">${next}</a></p>` : ""}${h("The whole count")}${table(s.items.map((i) => [i.name, amount(i) + older(i)]))}</div></body></html>`;
  return { subject: `Stock count, ${s.outlet}: ${lowText}`, text, html };
}

/** Emails the outlet's managers. The count is saved already, so nothing that goes wrong here may reach whoever shared it. */
export async function emailManagers(s: OutletStock, by: Me, site: string | null): Promise<"sent" | "off" | "failed"> {
  if (!dbConfigured()) return "off";
  try {
    const to = (await listPeople()).filter((p) => p.role === "manager" && p.email !== by.email && worksAt(p, s.outlet)).map((p) => p.email);
    if (!to.length) return "off";
    const tz = tzOr((await getKnowledge().catch(() => null))?.timezone);
    return await sendGmail({ to, ...countEmail(s, site, tz) }, `Stock count, ${s.outlet}`);
  } catch (e) {
    console.warn("[moncafe] emailing managers:", e instanceof Error ? e.message : e);
    return "failed";
  }
}
