// The restaurants on KoreFi (table mc_orgs). Server only.
import { everyOrg } from "./db";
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
  return (await activeOrgs()).find((o) => o.id === id) ?? null;
}
