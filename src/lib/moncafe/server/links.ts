// One-time links that let someone set their password: an invite to an org, or a new password for someone already in one.
// Each is an mc_connections row of the org (piece "workspace-invite"), named by the email, holding only the hash of the
// link's token. The token sits after the # of the address, so it never reaches a server log. Opening the link changes
// nothing (mail scanners open links): it's used up when a password is set. Server only.
import { createHash, randomBytes } from "node:crypto";
import { gateUsers } from "@/lib/gate";
import { db, everyOrg } from "./db";
import { mailConfigured, sendLinkEmail, siteUrl } from "./mail";
import { currentOrg, isDemoOrg, withOrg, type Org } from "./org";
import { orgById } from "./orgs";
import { hashPassword, newPassword } from "./passwords";
import { forgetPeople, INVITE_PIECE, orgPeople, PERSON_PIECE, personRow, record, type PersonRow } from "./people";
import { getKnowledge } from "./knowledge";
import { accessFor, isRole, mayChange, savedAccess, type Access, type InviteView, type LinkSent, type Me } from "../people";

const DAY = 24 * 60 * 60_000;
const LASTS = { join: 7 * DAY, reset: 60 * 60_000 };
export type LinkKind = keyof typeof LASTS;
export const PASSWORD_MIN = 10;

/** An invite carries the access they get; a password link none. */
type Meta = Partial<Access> & { kind: LinkKind; name: string; by?: string; until: number; sentAt: number };
type Row = { id: string; org: string; name: string; secret: string; meta: Meta; created_at: string };

/** A problem the person can fix: shown to them as it is. */
export class LinkError extends Error {}

const hash = (t: string) => createHash("sha256").update(t).digest("hex");
const EMAIL = /^[^\s@|,;]+@[^\s@|,;]+\.[^\s@|,;]+$/;
export const cleanEmail = (v: unknown) => String(v ?? "").trim().toLowerCase();

/** The email if a new person could have it, checked across every org: an email is how signing in finds the org. */
export async function freeEmail(v: unknown): Promise<string> {
  const email = cleanEmail(v);
  if (!EMAIL.test(email) || email.length > 200) throw new LinkError("That email doesn't look right.");
  if (gateUsers().has(email) || (await personRow(email, true))) throw new LinkError("That email already has a KoreFi login. Use another one.");
  return email;
}

const rowsOf = (kind: LinkKind, more: Record<string, string> = {}) => db.select<Row>("mc_connections", { piece: `eq.${INVITE_PIECE}`, "meta->>kind": `eq.${kind}`, order: "created_at.asc", ...more });

const accessIn = (r: Row): Access => savedAccess(r.meta) ?? accessFor("viewer");

/** The access asked for, if whoever is asking may give it. */
export async function wantedAccess(me: Me, b: { role?: unknown; admin?: unknown; outlets?: unknown }): Promise<Access> {
  if (!isRole(b.role)) throw new LinkError("Pick a role.");
  if (!me.team && !mayChange(me, b.role)) throw new LinkError("Only an owner can make someone an owner.");
  if (b.role === "staff" && !isDemoOrg()) throw new LinkError("The phone app for staff isn't ready for this restaurant yet.");
  const access = accessFor(b.role, b.admin, b.outlets);
  const known = (await getKnowledge()).outlets.map((o) => o.name);
  if (access.outlets.some((o) => !known.includes(o))) throw new LinkError("One of those outlets isn't in My restaurant any more. Choose again.");
  if (access.role === "staff" && !access.outlets.length) throw new LinkError("Choose where they work.");
  return access;
}

/** The org's invites that haven't been accepted. */
export const openInvites = async (): Promise<InviteView[]> => (await rowsOf("join")).map((r) => ({ id: r.id, email: r.name, name: r.meta.name, ...accessIn(r), by: r.meta.by, sentAt: new Date(r.meta.sentAt).toISOString(), expired: r.meta.until < Date.now() }));

/**
 * Makes the link and emails it. The same person's earlier link of that kind stops working. When it can't be emailed the
 * link still works, and `why` says so: whoever asked sends it on themselves.
 */
async function send(req: Request, kind: LinkKind, p: { email: string; name: string; access?: Access; by?: string }): Promise<LinkSent> {
  const site = siteUrl(req);
  if (!site) throw new LinkError("Set APP_URL to this site's address first, so the link goes to the right place.");
  for (const old of await rowsOf(kind, { name: `eq.${p.email}` })) await db.remove("mc_connections", old.id);
  const token = randomBytes(32).toString("base64url");
  const now = Date.now();
  const meta: Meta = { kind, name: p.name, ...p.access, by: p.by, until: now + LASTS[kind], sentAt: now };
  await db.insert("mc_connections", { piece: INVITE_PIECE, name: p.email, secret: hash(token), meta });
  // Staff only have the phone app, so their link opens the phone's own page.
  const staff = p.access?.role === "staff";
  const url = `${site}/invite${staff ? "?for=phone" : ""}#${token}`;
  const org = currentOrg().name;
  const mail =
    kind === "join" && staff
      ? { subject: `Join ${org} on KoreFi`, title: `Join ${org} on KoreFi`, text: `Hi ${p.name.split(" ")[0]}, ${p.by ?? "your manager"} added you to ${[org, ...(p.access!.outlets.length === 1 ? p.access!.outlets : [])].join(" ")}. On KoreFi you'll get your shifts, count the stock and check deliveries. Open this on your phone.`, button: `Join ${org}`, foot: "This link works once, for this email only." }
      : kind === "join"
      ? { subject: `Set up ${org} on KoreFi`, title: `You're invited to ${org} on KoreFi`, text: `${p.by ? `${p.by} has` : "We've"} given you access. Choose a password to get started.`, button: "Accept invite", foot: "This link works once, for 7 days. If you weren't expecting it, you can ignore this email." }
      : { subject: "Choose a new KoreFi password", title: "Choose a new password", text: `Use this link to set a new password for ${p.email}.`, button: "Set new password", foot: "This link works once, for an hour. If you didn't ask for it, you can ignore this email: your password hasn't changed." };
  try {
    await sendLinkEmail({ to: p.email, url, ...mail });
    return { email: p.email, link: url, emailed: true };
  } catch (e) {
    if (mailConfigured()) console.error("[mail]", e instanceof Error ? e.message : e);
    return { email: p.email, link: url, emailed: false, why: mailConfigured() ? "The email couldn't be sent." : "KoreFi's email isn't set up yet." };
  }
}

/** Invites someone to the current org. */
export async function invite(req: Request, p: { email: unknown; name: unknown; access: Access; by?: string }): Promise<LinkSent> {
  const name = String(p.name ?? "").trim().slice(0, 80);
  if (!name) throw new LinkError("Add their name.");
  return send(req, "join", { email: await freeEmail(p.email), name, access: p.access, by: p.by });
}

/** An open invite. */
export const openInvite = async (id: string) => (await rowsOf("join", { id: `eq.${id}` }))[0] ?? null;

/** The same invite with a new link; the old one stops working. Null: accepted or cancelled since. */
export async function resend(req: Request, id: string, by?: string): Promise<LinkSent | null> {
  const r = await openInvite(id);
  return r && send(req, "join", { email: await freeEmail(r.name), name: r.meta.name, access: accessIn(r), by: by ?? r.meta.by });
}

export async function cancelInvite(id: string): Promise<string | null> {
  const r = await openInvite(id);
  if (r) await db.remove("mc_connections", r.id);
  return r && r.name;
}

/** A password link for someone in the current org. */
const resetFor = (req: Request, person: Pick<PersonRow, "name" | "meta">) => send(req, "reset", { email: person.name, name: person.meta.name, access: savedAccess(person.meta) ?? undefined });

/** An admin resets someone: they're signed out everywhere, the old password stops working, and a link lets them choose another. */
export async function resetPerson(req: Request, person: PersonRow): Promise<LinkSent> {
  // The link first: if it can't be made, the old password still works.
  const sent = await resetFor(req, person);
  // Sessions are dated to the second, so the cut-off is too: a new one works straight away.
  await db.update("mc_connections", person.id, { secret: await hashPassword(newPassword()), meta: { ...person.meta, sessionsFrom: Math.floor(Date.now() / 1000) * 1000 } });
  forgetPeople();
  return sent;
}

const AGAIN_AFTER = 2 * 60_000;
/** "Forgot password": emails a link if the address has a login. Says nothing either way, so it can't be used to find out. */
export async function forgot(req: Request, v: unknown): Promise<void> {
  const email = cleanEmail(v);
  const person = email && !gateUsers().has(email) ? await personRow(email, true) : null;
  const org = person && (await orgById(person.org));
  if (!person || !org || !mailConfigured()) return;
  await withOrg(org, async () => {
    const [last] = await rowsOf("reset", { name: `eq.${email}` });
    if (last && Date.now() - last.meta.sentAt < AGAIN_AFTER) return;
    await resetFor(req, person);
  });
}

// ───────── Using a link ─────────

async function find(token: unknown): Promise<{ row: Row; org: Org } | null> {
  if (typeof token !== "string" || !/^[\w-]{43}$/.test(token)) return null;
  const [row] = await everyOrg.select<Row>("mc_connections", { piece: `eq.${INVITE_PIECE}`, secret: `eq.${hash(token)}` });
  const org = row && row.meta.until > Date.now() ? await orgById(row.org) : null;
  return org && { row, org };
}

export async function look(token: unknown): Promise<{ kind: LinkKind; email: string; name: string; org: string } | null> {
  const f = await find(token);
  return f && { kind: f.row.meta.kind, email: f.row.name, name: f.row.meta.name, org: f.org.name };
}

/** Sets the password and uses the link up. Returns the email to sign in; null when the link is no good. */
export async function redeem(req: Request, token: unknown, p: { password: unknown; name?: unknown }): Promise<string | null> {
  const f = await find(token);
  if (!f) return null;
  // Trimmed like the sign-in does.
  const password = typeof p.password === "string" ? p.password.trim() : "";
  if (password.length < PASSWORD_MIN || password.length > 200) throw new LinkError(`Use a password of at least ${PASSWORD_MIN} characters.`);
  const { row, org } = f;
  const secret = await hashPassword(password);
  return withOrg(org, async () => {
    // Claimed in one go, so two tries at once can't both use it.
    const claimed = await db.updateWhere<Row>("mc_connections", { id: `eq.${row.id}`, secret: `eq.${row.secret}` }, { secret: "" });
    if (!claimed.length) return null;
    try {
      const email = row.name;
      if (row.meta.kind === "reset") {
        const person = (await orgPeople()).find((x) => x.name === email);
        if (!person) return null;
        // To the second, as sessions are dated: the sign-in that follows works straight away, older ones end.
        await db.update("mc_connections", person.id, { secret, meta: { ...person.meta, sessionsFrom: Math.floor(Date.now() / 1000) * 1000 } });
        await record(req, { action: "people", text: "Set a new password" }, { email, name: person.meta.name });
      } else {
        await freeEmail(email);
        const name = String(p.name ?? "").trim().slice(0, 80) || row.meta.name;
        await db.insert("mc_connections", { piece: PERSON_PIECE, name: email, secret, meta: { name, ...accessIn(row), addedBy: row.meta.by } });
        await record(req, { action: "people", text: "Accepted their invite" }, { email, name });
      }
      forgetPeople();
    } catch (e) {
      // Not used after all: it can be tried again.
      await db.update("mc_connections", row.id, { secret: row.secret }).catch(() => {});
      throw e;
    }
    await db.remove("mc_connections", row.id).catch(() => {});
    return row.name;
  });
}
