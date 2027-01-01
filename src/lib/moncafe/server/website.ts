// Reads a restaurant's public website for setup (setupRead): its first page, and the few linked pages that usually hold
// the menu, hours and locations. Server only.
//
// The address is typed by a customer, so it may only lead to the public internet: every connection, redirects included,
// is checked against the address it really resolves to, at the moment it connects.
import { lookup as dnsLookup } from "node:dns";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";

export class WebsiteError extends Error {}

const PAGE_MAX = 3_000_000;
const PDF_MAX = 12_000_000;
const TIMEOUT = 10_000;
const MORE_PAGES = 4;
const TEXT_MAX = 60_000;

const closed = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3]] as const) closed.addSubnet(net, bits, "ipv4");
/** The public part of IPv6, less what can wrap an IPv4 address or is reserved. */
const open6 = new BlockList();
open6.addSubnet("2000::", 3, "ipv6");
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16]] as const) closed.addSubnet(net, bits, "ipv6");
export const isPublicIp = (ip: string) => (isIP(ip) === 4 ? !closed.check(ip, "ipv4") : isIP(ip) === 6 ? open6.check(ip, "ipv6") && !closed.check(ip, "ipv6") : false);

const publicOnly: LookupFunction = (host, options, cb) =>
  dnsLookup(host, { ...options, all: true }, (err, found) => {
    if (err) return cb(err, "", 4);
    const list = found as unknown as { address: string; family: number }[];
    if (!list.length || list.some((a) => !isPublicIp(a.address))) return cb(new WebsiteError("That address isn't a public website."), "", 4);
    if (options.all) (cb as unknown as (e: null, a: typeof list) => void)(null, list);
    else cb(null, list[0].address, list[0].family);
  });

/** "beanbar.com" → https://beanbar.com/. Null: not a web address. */
export function siteAddress(text: string): URL | null {
  const t = text.trim();
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`);
    return (u.protocol === "https:" || u.protocol === "http:") && !u.port && !u.username && !u.password && u.hostname.includes(".") ? u : null;
  } catch {
    return null;
  }
}

type Got = { url: URL; type: string; body: Buffer };
function getOnce(url: URL): Promise<Got | { to: string }> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  // A bare IP is never looked up, so it's checked here.
  if (isIP(host) && !isPublicIp(host)) return Promise.reject(new WebsiteError("That address isn't a public website."));
  return new Promise((resolve, reject) => {
    const req = (url.protocol === "https:" ? httpsRequest : httpRequest)(
      url,
      { lookup: publicOnly, signal: AbortSignal.timeout(TIMEOUT), agent: false, headers: { "User-Agent": "Mozilla/5.0 (compatible; KoreFi setup)", Accept: "text/html,application/pdf;q=0.9,*/*;q=0.5", "Accept-Encoding": "identity", "Accept-Language": "en" } },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location) return res.resume(), resolve({ to: res.headers.location });
        if (status !== 200) return res.resume(), reject(new WebsiteError(`That website answered with an error (${status}).`));
        const type = (res.headers["content-type"] ?? "").toLowerCase();
        const max = type.includes("pdf") ? PDF_MAX : PAGE_MAX;
        const parts: Buffer[] = [];
        let size = 0;
        res.on("data", (c: Buffer) => {
          size += c.length;
          if (size > max) req.destroy(new WebsiteError("That page is too big to read."));
          else parts.push(c);
        });
        res.on("end", () => resolve({ url, type, body: Buffer.concat(parts) }));
        res.on("error", reject);
      },
    );
    req.on("error", reject);
    req.end();
  });
}

async function get(start: URL): Promise<Got> {
  let url = start;
  for (let hops = 0; hops < 5; hops++) {
    const r = await getOnce(url);
    if (!("to" in r)) return r;
    const next = siteAddress(new URL(r.to, url).href);
    if (!next) throw new WebsiteError("That website sends visitors somewhere KoreFi can't follow.");
    url = next;
  }
  throw new WebsiteError("That website keeps redirecting.");
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", eacute: "é", ntilde: "ñ" };
const decode = (s: string) =>
  s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, e: string) => {
    if (e[0] !== "#") return ENTITIES[e.toLowerCase()] ?? all;
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : " ";
  });

export function pageText(html: string): string {
  // The site's own structured data often has the hours and addresses spelled out.
  const data = [...html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1].replace(/\s+/g, " ").slice(0, 8_000));
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "";
  const about = /<meta[^>]+name=["']description["'][^>]*>/i.exec(html)?.[0].match(/content=["']([^"']*)/i)?.[1] ?? "";
  const body = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|svg|noscript|template|iframe)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/?(p|div|li|ul|ol|h[1-6]|tr|td|th|br|section|article|header|footer|address)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  return [decode(title), decode(about), decode(body).replace(/[ \t ]+/g, " ").replace(/ ?\n[\s]*/g, "\n").trim(), ...data].filter((x) => x.trim()).join("\n");
}

const bare = (h: string) => h.replace(/^www\./, "");
/** Links on the same site that look like they hold what setup needs, most useful first. */
function usefulLinks(html: string, page: URL): URL[] {
  const want = [/menu|food|drinks/i, /location|visit|find-us|stores/i, /hours|contact/i, /about|story/i];
  const found = new Map<string, { url: URL; rank: number }>();
  for (const m of html.matchAll(/<a\b[^>]*?href=["']([^"'#]+)[^>]*>([\s\S]*?)<\/a>/gi)) {
    let url: URL | null = null;
    try {
      url = siteAddress(new URL(decode(m[1]), page).href);
    } catch {}
    if (!url) continue;
    url.hash = "";
    const pdf = /\.pdf$/i.test(url.pathname);
    // A menu PDF is often kept on the site builder's own address.
    if (bare(url.hostname) !== bare(page.hostname) && !pdf) continue;
    const says = `${url.pathname} ${m[2].replace(/<[^>]+>/g, " ")}`;
    const rank = want.findIndex((w) => w.test(says));
    if (rank < 0 || url.href === page.href || found.has(url.href)) continue;
    found.set(url.href, { url, rank });
  }
  return [...found.values()].sort((a, b) => a.rank - b.rank).map((x) => x.url);
}

/** The site's words, and a menu PDF if it links to one. */
export async function readWebsite(address: string): Promise<{ host: string; text: string; pdf: Buffer | null }> {
  const url = siteAddress(address);
  if (!url) throw new WebsiteError("That doesn't look like a web address. Write it like beanbar.com.");
  let first: Got;
  try {
    first = await get(url);
  } catch (e) {
    throw e instanceof WebsiteError ? e : new WebsiteError("KoreFi couldn't open that website. Check the address, or use your menu instead.");
  }
  const host = bare(first.url.hostname);
  if (first.type.includes("pdf")) return { host, text: "", pdf: first.body };
  const html = first.body.toString("utf8");
  const links = usefulLinks(html, first.url);
  const isPdf = (u: URL) => /\.pdf$/i.test(u.pathname);
  const picked = [...links.filter((u) => !isPdf(u)).slice(0, MORE_PAGES), ...links.filter(isPdf).slice(0, 1)];
  // A page that won't open is left out: the others may still have it.
  const more = (await Promise.allSettled(picked.map(get))).flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  const pages = [first, ...more.filter((p) => p.type.includes("html"))];
  const each = Math.floor(TEXT_MAX / pages.length);
  return { host, text: pages.map((p) => `=== ${p.url.pathname}\n${pageText(p.body.toString("utf8")).slice(0, each)}`).join("\n\n"), pdf: more.find((p) => p.type.includes("pdf"))?.body ?? null };
}

const ANSWER_MAX = 1_000_000;
/** A workflow's "Send HTTP Request" for a customer. Redirects aren't followed, and only public addresses connect. */
export async function publicRequest(address: string, method: string, body?: string): Promise<{ status: number; text: string }> {
  const url = siteAddress(address);
  if (!url) throw new WebsiteError("That isn't a web address this step can call. Write it like https://example.com/orders.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && !isPublicIp(host)) throw new WebsiteError("That address isn't on the public internet.");
  return new Promise((resolve, reject) => {
    const req = (url.protocol === "https:" ? httpsRequest : httpRequest)(
      url,
      { method, lookup: publicOnly, signal: AbortSignal.timeout(15_000), agent: false, headers: { "User-Agent": "KoreFi", Accept: "application/json, text/plain, */*;q=0.5", "Accept-Encoding": "identity", ...(body !== undefined && { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) }) } },
      (res) => {
        const parts: Buffer[] = [];
        let size = 0;
        res.on("data", (c: Buffer) => {
          size += c.length;
          if (size > ANSWER_MAX) req.destroy(new WebsiteError("That address sent back too much to use."));
          else parts.push(c);
        });
        res.on("end", () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(parts).toString("utf8") }));
        res.on("error", reject);
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}
