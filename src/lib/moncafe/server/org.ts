// Which restaurant (org) the code is working for. Server only.
//
// Set once at each way in (a signed-in request, Claude's token, an agent's web address, each org's turn on the clock)
// with withOrg, and carried through everything that starts from there. server/db puts it on every query, so code below
// that point never names an org. With none set, database calls throw: better no answer than another restaurant's.
import { AsyncLocalStorage } from "node:async_hooks";

export type Org = { id: string; name: string };

/** The demo restaurant. Only it gets generated sales, starter content, demo staff, and the phone, email and Sheets
 *  accounts in the server's settings: those are KoreFi's own, shared by nobody else. */
export const DEMO_ORG: Org = { id: "moncafe", name: "Mon' Cafe" };

// On globalThis: routes, the proxy and the engine's clock load this file separately.
const g = globalThis as unknown as { __korefiOrg?: AsyncLocalStorage<Org> };
const store = (g.__korefiOrg ??= new AsyncLocalStorage<Org>());

export const withOrg = <T>(org: Org, fn: () => T): T => store.run(org, fn);

export function currentOrg(): Org {
  const org = store.getStore();
  if (!org) throw new Error("No restaurant is set for this work (server/org withOrg).");
  return org;
}

/** Whether to use KoreFi's own accounts (phone, email, Sheets writer): only for the demo, and never when unsure. */
export const isDemoOrg = () => store.getStore()?.id === DEMO_ORG.id;

/** For messages and reports. (Scripts have no org set: they're the demo's.) */
export const restaurantName = () => (store.getStore() ?? DEMO_ORG).name;

/** Where messages are connected: the demo's workspace has Integrations, everyone else has setup. (Scripts are the demo's.) */
export const messagesPlace = () => (hasDemoData() ? "Integrations → Telegram" : "Setup, under Messages");

/** Something KoreFi can't work out because the restaurant hasn't given it the data. Shown as it is. */
export class NoDataError extends Error {}

/** Generated figures are the demo's alone. (Scripts have no org set, and may use them.) */
export const hasDemoData = () => !store.getStore() || isDemoOrg();
/** Another restaurant is told there's no data. */
export function demoDataOnly(what: string) {
  if (!hasDemoData()) throw new NoDataError(`KoreFi doesn't have ${what} for ${currentOrg().name} yet.`);
}
