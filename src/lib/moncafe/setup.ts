// A new restaurant's setup (the /welcome chat): its steps and what each one saves. Shared by the page and server/setup.
import type { NoteKey } from "./knowledge";
import type { SalesSummary } from "./sales";

export const DELIVERY_APPS = { doordash: "DoorDash", ubereats: "Uber Eats", grubhub: "Grubhub" } as const;
export type DeliveryAppId = keyof typeof DELIVERY_APPS;
export const DELIVERY_APP_IDS = Object.keys(DELIVERY_APPS) as DeliveryAppId[];

/** Read their website or menu, connect messages, check what was found. Sales and the rest of the notes come after. */
export const SETUP_STEPS = ["read", "messages", "review"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];
export const OUTLETS_MAX = 100;

/** What KoreFi can read (by file ending), and how big. Each file is its own request, and the host takes 4.5 MB in one. */
export const READABLE = ["pdf", "jpg", "jpeg", "png", "webp", "heic", "heif", "docx", "xlsx", "xlsm", "xls", "csv", "txt", "md"];
export const extOf = (name: string) => (/\.(\w+)$/.exec(name)?.[1] ?? "").toLowerCase();
export const FILES_MAX = 30;
export const FILE_BYTES_MAX = 4_000_000;

/** The parts of the knowledge base setup keeps. The rest is in My restaurant. */
export const SETUP_NOTES = ["about", "menu", "suppliers", "recipes", "howTo", "opening"] as const satisfies readonly NoteKey[];
export type SetupNote = (typeof SETUP_NOTES)[number];
/** Hours like "6:30 AM–7 PM". Empty: not given. */
export type SetupOutlet = { name: string; weekdays: string; weekends: string };
/** What one file or website says. `timezone`: "" when it gives no place. `cut`: too long, so only the first part was read. */
export type Found = { notes: Partial<Record<SetupNote, string>>; outlets: SetupOutlet[]; timezone: string; cut: boolean };
/** A file with sales in it goes through the sales upload instead. */
export type ReadResult = { found: Found } | { sales: true };
/** Where KoreFi messages the owner. A bot without a `chat` isn't finished: KoreFi doesn't know who to write to. */
export type Messaging = { telegram: { id: string; name: string; chat: string | null; /** KoreFi's own bot. */ shared: boolean } | null; sendblue: { number: string } | null };
export const canMessage = (m: Messaging) => !!(m.telegram?.chat || m.sendblue);

export type SetupView = {
  name: string;
  timezone: string;
  outlets: SetupOutlet[];
  notes: Record<SetupNote, string>;
  messaging: Messaging;
  /** KoreFi has its own bot here, so Telegram is one tap. */
  sharedBot: boolean;
  sales: SalesSummary | null;
  /** Seen in the sales file. */
  apps: DeliveryAppId[];
  /** What the first step was read from ("beanbar.com and your menu"); empty when they'd rather type. */
  readFrom: string;
  done: SetupStep[];
  /** Skipped the whole setup. `checked`: went through the details after that. */
  skipped: boolean;
  checked: boolean;
};
/** One answer. `was`: the outlet's name before this change. `from`: what it was read from. `timezone`: in the first step, their
 *  computer's unless an address said otherwise. Outlets in "read" and "knowledge" are added to the ones already there. */
export type SetupAnswer =
  | { step: "read"; timezone: string; from?: string; notes?: Partial<Record<SetupNote, string>>; outlets?: SetupOutlet[] }
  | { step: "skip"; timezone: string }
  | { step: "messages"; /** Nothing connected, and that's fine for now. */ skip?: boolean }
  | { step: "sales" }
  | { step: "review"; name: string; timezone: string; outlets: (SetupOutlet & { was?: string })[]; /** The outlets they were shown: one that isn't in here was added meanwhile, so it stays. */ shown: string[]; notes: Partial<Record<SetupNote, string>> }
  | { step: "knowledge"; notes: Partial<Record<SetupNote, string>>; outlets?: SetupOutlet[]; timezone?: string; from?: string };
/** What the agents still need to know before they can help. */
export const missingInfo = (notes: Record<"menu" | "recipes" | "suppliers", string>, outlets: SetupOutlet[]) =>
  [!notes.menu && "menu", !outlets.some((o) => o.weekdays || o.weekends) && "hours", !notes.recipes && "recipes", !notes.suppliers && "suppliers"].filter((x) => !!x) as string[];
/** The first step still to do, or null once setup is finished. */
export const nextStep = (v: SetupView): SetupStep | null => SETUP_STEPS.find((s) => !v.done.includes(s)) ?? null;
