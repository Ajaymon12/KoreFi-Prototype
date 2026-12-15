// Who can sign in to the shared workspace and what each role can do. Safe in the browser: no secrets here.
// The server side (sessions, storage, the change log) is server/people.ts.

export const ROLE_LIST = ["viewer", "editor", "admin"] as const;
export type AccessRole = (typeof ROLE_LIST)[number];

export const ACCESS_ROLES: Record<AccessRole, { label: string; can: string }> = {
  admin: { label: "Admin", can: "Everything an editor can do, plus people and integrations." },
  editor: { label: "Editor", can: "Edits, duplicates, runs and publishes agents, and changes My restaurant." },
  viewer: { label: "Viewer", can: "Looks at agents, runs and dashboards, and asks questions in chat." },
};

export const isAccessRole = (v: unknown): v is AccessRole => ROLE_LIST.includes(v as AccessRole);
/** Each role can do what the ones before it can. */
export const allows = (role: AccessRole, need: AccessRole) => ROLE_LIST.indexOf(role) >= ROLE_LIST.indexOf(need);

/** Who is asking. `gate` false: sign-in is off (a developer's own computer), so there's no real person behind it. */
export type Me = { email: string; name: string; role: AccessRole; gate: boolean; /** The restaurant they work in, and the only one they can see. */ org: { id: string; name: string }; /** KoreFi's own team: may add customers (/admin). */ team: boolean };
/** Someone invited who hasn't chosen a password yet. */
export type InviteView = { id: string; email: string; name: string; role: AccessRole; by?: string; sentAt: string; expired: boolean };
/** A one-time link. `emailed` false: it has to be passed on by hand, and `why` says why. */
export type LinkSent = { email: string; link: string; emailed: boolean; why?: string };
/** A restaurant on KoreFi, for /admin. */
export type OrgView = { id: string; name: string; active: boolean; createdAt: string; people: { id: string; name: string; email: string }[]; invites: InviteView[]; demo: boolean };
/** `fixed`: the login is set on the server (DEMO_USERS), so it can't be changed in Settings. */
export type PersonView = { id: string; email: string; name: string; role: AccessRole; fixed: boolean; addedAt?: string; addedBy?: string };

export type LogAction = "edit" | "create" | "duplicate" | "delete" | "publish" | "restore" | "run" | "on" | "off" | "schedule" | "restaurant" | "integration" | "people" | "signin" | "request";
export type LogEntry = { id: string; at: string; by: { email: string; name: string }; action: LogAction; text: string; detail?: string; flowId?: string };
