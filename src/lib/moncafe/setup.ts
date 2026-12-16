// A new restaurant's setup (the /welcome chat): its steps and what each one saves. Shared by the page and server/setup.
import type { SalesSummary } from "./sales";

export const DELIVERY_APPS = { doordash: "DoorDash", ubereats: "Uber Eats", grubhub: "Grubhub" } as const;
export type DeliveryAppId = keyof typeof DELIVERY_APPS;
export const DELIVERY_APP_IDS = Object.keys(DELIVERY_APPS) as DeliveryAppId[];

export const SETUP_STEPS = ["welcome", "restaurant", "sales", "apps", "review"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];
export const OUTLETS_MAX = 100;

export type SetupView = {
  name: string;
  timezone: string;
  outlets: string[];
  sales: SalesSummary | null;
  /** null: not asked yet. Empty: none of them. */
  apps: DeliveryAppId[] | null;
  /** Answered, or skipped, so the chat carries on from the first one left. */
  done: SetupStep[];
  /** Outlets that came from the sales file rather than being typed in. */
  fromSales: string[];
};
/** One step's answer. */
export type SetupAnswer = { step: "welcome" | "sales" | "review" } | { step: "restaurant"; name: string; outlets: string[]; timezone: string } | { step: "apps"; apps: DeliveryAppId[] };
/** The first step still to do, or null once setup is finished. */
export const nextStep = (v: SetupView): SetupStep | null => SETUP_STEPS.find((s) => !v.done.includes(s)) ?? null;
