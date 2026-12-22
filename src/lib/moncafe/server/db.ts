// Tiny Supabase (PostgREST) client for the engine. Server only: it uses the service-role key.
// Plain fetch, no SDK. Tables are in supabase/moncafe.sql and supabase/orgs.sql.
import { apiFetch } from "./apiCalls";
import { currentOrg } from "./org";

/** The project URL. Accepts the REST endpoint Supabase also shows (…supabase.co/rest/v1/) and trims it back. */
const url = () => process.env.SUPABASE_URL?.trim().replace(/\/+$/, "").replace(/\/rest\/v1$/, "");
const key = () => process.env.SUPABASE_SERVICE_ROLE_KEY;

export const dbConfigured = () => !!(url() && key());

const VERB: Record<string, string> = { GET: "Read", POST: "Add to", PATCH: "Update", DELETE: "Delete from" };

export class DbError extends Error {}

async function rest<T>(path: string, init: RequestInit & { prefer?: string; uncounted?: boolean } = {}): Promise<T> {
  if (!dbConfigured()) throw new DbError("Supabase isn't set up: add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to .env.local.");
  // The API monitor's own reads and saves aren't counted, or each save would call for another.
  const { prefer, uncounted, ...options } = init;
  const send = uncounted ? fetch : (u: string, i: RequestInit) => apiFetch({ service: "supabase", op: `${VERB[init.method ?? "GET"] ?? init.method} ${path.split("?")[0]}`, routine: true }, u, i);
  const res = await send(`${url()}/rest/v1/${path}`, {
    ...options,
    cache: "no-store",
    headers: {
      apikey: key()!,
      Authorization: `Bearer ${key()}`,
      "Content-Type": "application/json",
      ...(prefer ? { Prefer: prefer } : {}),
      ...init.headers,
    },
  });
  if (!res.ok) {
    const body = await res.text();
    if (res.status === 404 || /does not exist|schema cache/i.test(body)) throw new DbError("Supabase tables are missing: run supabase/moncafe.sql, then supabase/orgs.sql, in the SQL Editor.");
    throw new DbError(`Supabase ${res.status}: ${body.slice(0, 300)}`);
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

const q = (params: Record<string, string>) => new URLSearchParams(params).toString();

/** What each org owns. Every other table needs its own thinking, so it isn't reachable through `db`. */
export type OrgTable = "mc_connections" | "mc_flows" | "mc_runs";
type Filter = Record<string, string>;
type Values = Record<string, unknown>;

/** The current org's rows only (server/org): the filter goes on last, so nothing passed in can widen it. */
const mine = (params: Filter = {}) => q({ ...params, org: `eq.${currentOrg().id}` });
/** A row never changes org. */
const kept = (patch: Values) => Object.fromEntries(Object.entries(patch).filter(([k]) => k !== "org"));
const returning = { prefer: "return=representation" };

/**
 * The current org's rows. Another org's id reads as not found, and updates and removals leave it alone. Throws when no
 * org is set. For the few lookups that come before the org is known, see everyOrg.
 */
export const db = {
  select: async <T>(table: OrgTable, params: Filter = {}) => rest<T[]>(`${table}?${mine({ select: "*", ...params })}`),
  one: async <T>(table: OrgTable, id: string) => (await rest<T[]>(`${table}?${mine({ select: "*", id: `eq.${id}` })}`))[0] ?? null,
  insert: async <T>(table: OrgTable, row: Values) => (await rest<T[]>(table, { method: "POST", body: JSON.stringify({ ...row, org: currentOrg().id }), ...returning }))[0],
  update: async <T>(table: OrgTable, id: string, patch: Values) => (await rest<T[]>(`${table}?${mine({ id: `eq.${id}` })}`, { method: "PATCH", body: JSON.stringify(kept(patch)), ...returning }))[0],
  /** Changes the rows that match, in one go, and returns them: none means someone else got there first. */
  updateWhere: async <T>(table: OrgTable, where: Filter, patch: Values) => rest<T[]>(`${table}?${mine(where)}`, { method: "PATCH", body: JSON.stringify(kept(patch)), ...returning }),
  remove: async (table: OrgTable, id: string) => rest<void>(`${table}?${mine({ id: `eq.${id}` })}`, { method: "DELETE" }),
};

/** Adding a restaurant, renaming it, or switching it off and on (server/orgs, server/setup). */
export const orgTable = {
  rename: async (id: string, name: string) => void (await rest(`mc_orgs?${q({ id: `eq.${id}` })}`, { method: "PATCH", body: JSON.stringify({ name }), ...returning })),
  insert: async <T>(row: { id: string; name: string }) => (await rest<T[]>("mc_orgs", { method: "POST", body: JSON.stringify(row), ...returning }))[0],
  setActive: async <T>(id: string, active: boolean) => (await rest<T[]>(`mc_orgs?${q({ id: `eq.${id}` })}`, { method: "PATCH", body: JSON.stringify({ active }), ...returning }))[0],
};

/**
 * Reads across every org, for finding out which org something belongs to: who is signing in, whose token or web address
 * this is, which orgs the clock runs. Read only. Do the work itself inside withOrg, with `db`.
 */
export const everyOrg = {
  select: <T>(table: OrgTable | "mc_orgs", params: Record<string, string>) => rest<T[]>(`${table}?${q({ select: "*", ...params })}`),
};

/** The API monitor's own table (supabase/api-monitor.sql). It counts calls for the whole server, not one org's. */
const CALLS = "mc_api_calls";
export const callsTable = {
  read: <T>(params: Record<string, string>) => rest<T[]>(`${CALLS}?${q(params)}`, { uncounted: true }),
  /** Adds the row, or replaces the one with its id. */
  keep: (row: Values & { id: string }) => rest<void>(`${CALLS}?on_conflict=id`, { method: "POST", body: JSON.stringify(row), prefer: "resolution=merge-duplicates,return=minimal", uncounted: true }),
  /** Deletes the hours before this one. */
  prune: (before: string) => rest<void>(`${CALLS}?${q({ hour: `lt.${before}` })}`, { method: "DELETE", uncounted: true }),
};
