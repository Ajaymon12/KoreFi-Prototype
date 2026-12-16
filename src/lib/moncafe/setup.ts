// A new restaurant's setup (the /welcome chat): its steps and what each one saves. Shared by the page and server/setup.
import type { NoteKey } from "./knowledge";
import type { SalesSummary } from "./sales";

export const DELIVERY_APPS = { doordash: "DoorDash", ubereats: "Uber Eats", grubhub: "Grubhub" } as const;
export type DeliveryAppId = keyof typeof DELIVERY_APPS;
export const DELIVERY_APP_IDS = Object.keys(DELIVERY_APPS) as DeliveryAppId[];

export const SETUP_STEPS = ["welcome", "restaurant", "messages", "sales", "apps", "hours", "knowledge", "review"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];
export const OUTLETS_MAX = 100;

/** The parts of the knowledge base setup asks for. The rest is in My restaurant. */
export const SETUP_NOTES = ["about", "menu", "suppliers", "recipes", "howTo", "opening"] as const satisfies readonly NoteKey[];
export type SetupNote = (typeof SETUP_NOTES)[number];
/** One outlet's hours ("6:30 AM–7 PM") and who runs it. Empty: not given. */
export type OutletHours = { name: string; weekdays: string; weekends: string; manager: string };
/** Where KoreFi messages the owner. A bot without a `chat` isn't finished: KoreFi doesn't know who to write to. */
export type Messaging = { telegram: { id: string; name: string; chat: string | null } | null; sendblue: { number: string } | null };
export const canMessage = (m: Messaging) => !!(m.telegram?.chat || m.sendblue);

export type SetupView = {
  name: string;
  timezone: string;
  outlets: string[];
  messaging: Messaging;
  hours: OutletHours[];
  notes: Record<SetupNote, string>;
  sales: SalesSummary | null;
  /** null: not asked yet. Empty: none of them. */
  apps: DeliveryAppId[] | null;
  /** Answered, or skipped, so the chat carries on from the first one left. */
  done: SetupStep[];
  /** Outlets that came from the sales file rather than being typed in. */
  fromSales: string[];
};
/** One step's answer. */
export type SetupAnswer = { step: "welcome" | "messages" | "sales" | "review" } | { step: "restaurant"; name: string; outlets: string[]; timezone: string } | { step: "apps"; apps: DeliveryAppId[] } | { step: "hours"; outlets: OutletHours[] } | { step: "knowledge"; notes: Partial<Record<SetupNote, string>> };
/** The first step still to do, or null once setup is finished. */
export const nextStep = (v: SetupView): SetupStep | null => SETUP_STEPS.find((s) => !v.done.includes(s)) ?? null;
