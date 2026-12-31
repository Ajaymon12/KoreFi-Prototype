import { BRAND, BRAND_LOGO, STORES, type Store } from "@/lib/finance/outlets";
import { asset } from "@/lib/asset";
import { MONCAFE_STORES } from "@/lib/moncafe/outlets";

// The restaurants a /mvp3 viewer can switch between (top-bar switcher), one per stage of a KoreFi customer:
//  - Taco Pros: the full demo chain, 34 outlets and years of reports (every /mvp2 report follows it).
//  - Saffron Grill: 6 outlets with 6 months of reports in, but nothing turned on yet: no chats, and every
//    agent is "Not live" until the owner runs it. Its agents read the same reports, cut to its outlets.
//  - Little Pho: the first-time user. Selecting it (and every refresh) opens straight on the welcome chat in
//    components/mvp3/Onboarding, where the agents connect the delivery apps with the owner (no sign-up screen).
//    No reports have arrived, so there are no chats and every agent is learning; questions are answered on
//    Taco Pros sample data, labelled as such.
//  - Masa Kitchen: the same use case as Taco Pros (same 34 outlets, reports, Home, pinned dashboards and agents),
//    but a locked-down workspace: no New chat, no creating or duplicating agents, and Settings
//    shows only the email. See `limited`. Its dashboards are pinned by KoreFi (`teamPinned`), and like Taco Pros
//    it always lands on Home.
// Prototype: Saffron Grill borrows six Taco Pros outlets so its figures still come from the report data.

export type AccountStage = "active" | "new";

export type Account = {
  id: string;
  name: string;
  logo?: string;
  stores: readonly Store[];
  stage: AccountStage;
  /** All the reports are in, but no agent has been turned on: no chats, no run history, every agent Not live. */
  agentsOff?: boolean;
  /** Gets the Home page (live agent summary, components/mvp3/AgentHome). Taco Pros only for now. */
  home?: boolean;
  /** A customer's own restaurant, from their login (lib/mvp3/ownAccount): real data only, no samples. */
  own?: boolean;
  /** Locked-down workspace: no New chat, no new or duplicated agents, Settings shows email only. */
  limited?: boolean;
  /** KoreFi pinned its dashboards: labelled so, each dashboard's chat opens on a summary with suggestions,
   *  and the empty chat (/mvp3) summarises them. It still lands on Home. */
  teamPinned?: boolean;
  /** How much history KoreFi holds, shown in the switcher. */
  history: string;
  /** The data sources KoreFi has for this restaurant (agent `access` names). An agent reading anything else asks the
   *  owner for it on Run instead of running (lib/mvp3/flows). */
  has?: string[];
  /** The agent page's "Has" line. */
  hasLabel?: string;
};
const DATA = ["DoorDash", "Uber Eats", "Grubhub", "POS"];

export const ACCOUNTS: Account[] = [
  { id: "tacopros", name: BRAND, logo: BRAND_LOGO, stores: STORES, stage: "active", home: true, history: "34 outlets · 2 years of reports", has: DATA, hasLabel: "Toast sales and delivery-app reports, last 2 years" },
  { id: "saffron", name: "Copper Kettle Grill", logo: asset("/logos/copper-kettle-grill.svg"), stores: STORES.slice(0, 6), stage: "active", agentsOff: true, history: "6 outlets · 6 months of reports", has: DATA, hasLabel: "Toast sales, last 6 months" },
  { id: "masa", name: "Agave Kitchen", logo: asset("/logos/agave-kitchen.svg"), stores: STORES, stage: "active", home: true, limited: true, teamPinned: true, history: "34 outlets · 2 years of reports", has: DATA, hasLabel: "Toast sales and delivery-app reports, last 2 years" },
  { id: "moncafe", name: "Mon' Cafe", logo: asset("/logos/mon-cafe.svg"), stores: MONCAFE_STORES.map((o) => o.store), stage: "active", home: true, history: "10 outlets · 1 year of reports", has: DATA, hasLabel: "Toast sales and delivery-app reports, last year" },
  { id: "littlepho", name: "Maple Street Diner", logo: asset("/logos/maple-street-diner.svg"), stores: STORES, stage: "new", history: "Joined today · no reports yet" },
];

/** A refresh opens as the first-time user, on the welcome chat, so a demo starts from the beginning. */
export const DEFAULT_ACCOUNT = ACCOUNTS.find((a) => a.stage === "new")!;
export const DATA_ACCOUNT = ACCOUNTS[0];

/** Gets the Home page: the accounts with `home`, plus one with every agent off, which opens on its first-run state
 *  (Figma "Home · scenarios" › H7). Only `home` accounts land on it. */
/** A customer's dashboards, one for each of KoreFi's agents (lib/moncafe/customer CUSTOMER_AGENTS). The first also shows
 *  uploaded sales, so it's there before any payout reports are. */
export const STORES_DASH = "dash-stores";
export const OWN_DASHES = [
  { id: STORES_DASH, workflow: "payouts", title: "Payout reconciliation", about: "What the delivery apps paid each store, and what they kept." },
  { id: "dash-offers", workflow: "promo", title: "Promos", about: "What offers and ads cost, and which offers cost the least for their sales." },
  { id: "dash-alerts", workflow: "alerts", title: "Unusual days", about: "Days with low sales, high ad spend or a low payout for that store." },
];
/** The dashboards to show: one appears once its own agent has run, and no other agent can fill it. Without payout reports, only the first (uploaded sales). */
export const ownDashes = (flows: { state?: { skillId?: string; dashboard?: { id: string } } | null }[], hasPayouts: boolean) =>
  hasPayouts ? OWN_DASHES.filter((d) => flows.some((f) => f.state?.skillId === d.workflow && f.state.dashboard?.id === d.id)) : [{ ...OWN_DASHES[0], title: "Sales" }];
/** Its agents, settings and connections are real (the engine in lib/moncafe), not part of the sample accounts. */
export const isReal = (a: Account) => a.id === "moncafe" || !!a.own;
export const hasHome = (a: Account) => !!(a.home || a.agentsOff);
