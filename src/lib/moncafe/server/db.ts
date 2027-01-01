// Tiny Supabase (PostgREST) client for the Mon' Cafe engine. Server only: it uses the service-role key.
// Plain fetch, no SDK. Tables are in supabase/moncafe.sql.

/** The project URL. Accepts the REST endpoint Supabase also shows (…supabase.co/rest/v1/) and trims it back. */
const url = () => process.env.SUPABASE_URL?.trim().replace(/\/+$/, "").replace(/\/rest\/v1$/, "");
const key = () => process.env.SUPABASE_SERVICE_ROLE_KEY;

export const dbConfigured = () => !!(url() && key());

export class DbError extends Error {}

async function rest<T>(path: string, init: RequestInit & { prefer?: string } = {}): Promise<T> {
  if (!dbConfigured()) throw new DbError("Supabase isn't set up: add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to .env.local.");
  const res = await fetch(`${url()}/rest/v1/${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      apikey: key()!,
      Authorization: `Bearer ${key()}`,
      "Content-Type": "application/json",
      ...(init.prefer ? { Prefer: init.prefer } : {}),
      ...init.headers,
    },
  });
  if (!res.ok) {
    const body = await res.text();
    if (res.status === 404 || /does not exist|schema cache/i.test(body)) throw new DbError("Supabase tables are missing: run supabase/moncafe.sql in the SQL Editor.");
    throw new DbError(`Supabase ${res.status}: ${body.slice(0, 300)}`);
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

const q = (params: Record<string, string>) => new URLSearchParams(params).toString();

export const db = {
  select: <T>(table: string, params: Record<string, string> = {}) => rest<T[]>(`${table}?${q({ select: "*", ...params })}`),
  one: async <T>(table: string, id: string) => (await rest<T[]>(`${table}?${q({ select: "*", id: `eq.${id}` })}`))[0] ?? null,
  insert: async <T>(table: string, row: Record<string, unknown>) => (await rest<T[]>(table, { method: "POST", body: JSON.stringify(row), prefer: "return=representation" }))[0],
  update: async <T>(table: string, id: string, patch: Record<string, unknown>) => (await rest<T[]>(`${table}?${q({ id: `eq.${id}` })}`, { method: "PATCH", body: JSON.stringify(patch), prefer: "return=representation" }))[0],
  /** Changes the rows that match, in one go, and returns them: none means someone else got there first. */
  updateWhere: <T>(table: string, where: Record<string, string>, patch: Record<string, unknown>) => rest<T[]>(`${table}?${q(where)}`, { method: "PATCH", body: JSON.stringify(patch), prefer: "return=representation" }),
  remove: (table: string, id: string) => rest<void>(`${table}?${q({ id: `eq.${id}` })}`, { method: "DELETE" }),
};
