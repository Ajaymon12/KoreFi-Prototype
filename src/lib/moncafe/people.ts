// Who can sign in to the shared workspace and what each role can do. Safe in the browser: no secrets here.
// The server side (sessions, storage, the change log) is server/people.ts.

export const ROLE_LIST = ["owner", "manager", "staff"] as const;
export type Role = (typeof ROLE_LIST)[number];
/** `viewer`: someone from before these roles who could only look. They still can, until an admin picks their role. */
export type PersonRole = Role | "viewer";

export const ROLES: Record<PersonRole, { label: string; can: string }> = {
  owner: { label: "Owner", can: "Everything, at every outlet. Always has admin access." },
  manager: { label: "Manager", can: "Edits, runs and publishes agents, and changes My restaurant." },
  staff: { label: "Staff", can: "Only the phone app, to count stock. Can't be an admin." },
  viewer: { label: "No role yet", can: "Could only look before. Still can, until you pick a role." },
};

/** `admin`: may add people and change integrations. Owners always, staff never. `outlets`: which ones they work with; empty: every outlet. */
export type Access = { role: PersonRole; admin: boolean; outlets: string[] };

export const isRole = (v: unknown): v is Role => ROLE_LIST.includes(v as Role);
/** Access that follows the rules above, whatever was asked for or saved. */
export const accessFor = (role: PersonRole, admin?: unknown, outlets?: unknown): Access => ({
  role,
  admin: role === "owner" || (role === "manager" && admin === true),
  outlets: role === "owner" || !Array.isArray(outlets) ? [] : [...new Set(outlets.filter((o): o is string => typeof o === "string"))],
});
/** As saved. Before these roles there were admins (now owners), editors (managers) and viewers. Null: not a role. */
export function savedAccess(m: { role?: unknown; admin?: unknown; outlets?: unknown }): Access | null {
  const role = m.role === "admin" ? "owner" : m.role === "editor" ? "manager" : m.role;
  return isRole(role) || role === "viewer" ? accessFor(role, m.admin, m.outlets) : null;
}

/** Set when a manager on a phone asks for the full workspace; until the browser closes, / no longer opens the phone app. */
export const FULL_COOKIE = "kf_full";

/** What a route or a button takes. Staff reach only what asks for "staff". */
const LEVELS = ["staff", "viewer", "editor", "admin"] as const;
export type Level = (typeof LEVELS)[number];
const levelOf = (a: Pick<Access, "role" | "admin">): Level => (a.role === "staff" || a.role === "viewer" ? a.role : a.role === "owner" || a.admin ? "admin" : "editor");
/** Each level can do what the ones before it can. */
export const allows = (who: Pick<Access, "role" | "admin">, need: Level) => LEVELS.indexOf(levelOf(who)) >= LEVELS.indexOf(need);
/** Only an owner adds, changes or removes an owner. */
export const mayChange = (me: Pick<Access, "role" | "admin">, them: PersonRole) => allows(me, "admin") && (them !== "owner" || me.role === "owner");

export const outletsText = (a: Access) => (!a.outlets.length ? "Every outlet" : a.outlets.length > 2 ? `${a.outlets.length} outlets` : a.outlets.join(" and "));
/** "Manager with admin access, Hyde Park" */
export const accessText = (a: Access) => `${ROLES[a.role].label}${a.admin && a.role !== "owner" ? " with admin access" : ""}, ${outletsText(a).replace("Every", "every")}`;

/** Who is asking. `gate` false: sign-in is off (a developer's own computer), so there's no real person behind it. */
export type Me = Access & { email: string; name: string; gate: boolean; /** The restaurant they work in, and the only one they can see. */ org: { id: string; name: string }; /** KoreFi's own team: may add customers (/admin). */ team: boolean };
/** Someone invited who hasn't chosen a password yet. */
export type InviteView = Access & { id: string; email: string; name: string; by?: string; sentAt: string; expired: boolean };
/** A one-time link. `emailed` false: it has to be passed on by hand, and `why` says why. */
export type LinkSent = { email: string; link: string; emailed: boolean; why?: string };
/** A restaurant on KoreFi, for /admin. */
export type OrgView = { id: string; name: string; active: boolean; createdAt: string; people: { id: string; name: string; email: string }[]; invites: InviteView[]; demo: boolean };
/** `fixed`: the login is set on the server (DEMO_USERS), so it can't be changed in Settings. */
export type PersonView = Access & { id: string; email: string; name: string; fixed: boolean; addedAt?: string; addedBy?: string };

export type LogAction = "edit" | "create" | "duplicate" | "delete" | "publish" | "restore" | "run" | "on" | "off" | "schedule" | "restaurant" | "integration" | "people" | "signin" | "request";
export type LogEntry = { id: string; at: string; by: { email: string; name: string }; action: LogAction; text: string; detail?: string; flowId?: string };
