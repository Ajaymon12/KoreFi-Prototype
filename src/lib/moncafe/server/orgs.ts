// The restaurants on KoreFi (table mc_orgs). Server only.
// The site gate (proxy.api.ts) loads this too, and can't load node: modules.
import { everyOrg, orgTable } from "./db";
import { DEMO_ORG, type Org } from "./org";

const KEEP_MS = 30_000;
let cache: { at: number; orgs: Promise<Org[]> } | null = null;

/** Every org that's switched on, kept for half a minute: the clock asks every few seconds. */
export function activeOrgs(): Promise<Org[]> {
  if (cache && Date.now() - cache.at < KEEP_MS) return cache.orgs;
  const orgs = everyOrg.select<Org>("mc_orgs", { select: "id,name", active: "eq.true", order: "created_at.asc" });
  const mine = { at: Date.now(), orgs };
  cache = mine;
  // A failed read isn't kept.
  orgs.catch(() => void (cache === mine && (cache = null)));
  return orgs;
}

/** The org, or null when it doesn't exist or is switched off: nobody in it can sign in, and nothing of its runs. */
export async function orgById(id: string): Promise<Org | null> {
  if (id === DEMO_ORG.id) return DEMO_ORG;
  const kept = (await activeOrgs()).find((o) => o.id === id);
  if (kept) return kept;
  // Not in what's kept: it may have been added in the last half minute.
  return (await everyOrg.select<Org>("mc_orgs", { select: "id,name", id: `eq.${id}`, active: "eq.true" }))[0] ?? null;
}

/** A restaurant changed: read them again. */
export const forgetOrgs = () => void (cache = null);

/** Adds a restaurant, empty. Its id is for the database: the name's letters, and a few random ones so two can share a name. */
export async function addOrg(name: string): Promise<Org> {
  const slug = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "") || "org";
  const tail = Array.from(crypto.getRandomValues(new Uint8Array(3)), (b) => b.toString(16).padStart(2, "0")).join("");
  const { id } = await orgTable.insert<Org>({ id: `${slug}-${tail}`, name });
  cache = null;
  return { id, name };
}

/** Off: its people are signed out within half a minute and its agents stop. Nothing is deleted. */
export async function setOrgActive(id: string, active: boolean): Promise<boolean> {
  const row = await orgTable.setActive<Org>(id, active);
  cache = null;
  return !!row;
}
