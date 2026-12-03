// Activepieces template format, reverse-engineered from the public endpoint
// GET https://cloud.activepieces.com/api/v1/templates/<id> (no auth needed for official templates).
// Source sample: templates/investor-update-deck.json ("Create Investor Update Deck", schemaVersion 18).
// See docs/activepieces-template-format.md for the walkthrough.

import investorUpdateDeck from "./templates/investor-update-deck.json";

/** How a property's value was set in the builder. Only MANUAL appears in the sample. */
export type PropertySetting = { type: "MANUAL" | string; schema?: Record<string, unknown> };

export type ErrorHandling = {
  retryOnFailure: { value: boolean };
  continueOnFailure: { value: boolean };
};

/** One piece call. `input` values may hold {{...}} expressions (see Ref below). */
export type PieceSettings = {
  pieceName: string; // e.g. "@activepieces/piece-stripe"
  pieceVersion: string; // semver range, e.g. "~0.6.4"
  input: Record<string, unknown>;
  propertySettings: Record<string, PropertySetting>;
};

export type ApAction = {
  name: string; // step_1, step_2 ... referenced by later steps
  displayName: string;
  type: "PIECE" | "CODE" | "LOOP_ON_ITEMS" | "ROUTER" | string;
  valid: boolean;
  skip?: boolean;
  lastUpdatedDate?: string;
  settings: PieceSettings & { actionName: string; errorHandlingOptions?: ErrorHandling };
  /** Steps form a singly linked list: each step points at the next. */
  nextAction?: ApAction;
};

export type ApTrigger = {
  name: "trigger";
  displayName: string;
  type: "PIECE_TRIGGER" | "WEBHOOK" | "EMPTY" | string;
  valid: boolean;
  settings: PieceSettings & { triggerName: string };
  nextAction?: ApAction;
};

export type ApFlow = {
  displayName: string;
  schemaVersion: string;
  valid: boolean;
  notes: unknown[];
  trigger: ApTrigger;
};

export type ApTemplate = {
  id: string;
  created: string;
  updated: string;
  name: string;
  summary: string;
  description: string;
  type: "OFFICIAL" | "CUSTOM" | string;
  platformId: string | null;
  status: "PUBLISHED" | string;
  flows: ApFlow[];
  tables: unknown[] | null;
  /** Shown as chips on the template page: savings per year and time saved. */
  tags: { title: string; color: string }[];
  blogUrl: string | null; // the "Setup guide" link
  metadata: unknown;
  author: string;
  categories: string[];
  pieces: string[];
};

export const INVESTOR_UPDATE_DECK = investorUpdateDeck as ApTemplate;

/** A flat step, as the template page draws it: "1. Every Month · Schedule". */
export type FlatStep = {
  index: number; // 1-based; the trigger is 1
  name: string; // "trigger" | "step_N"
  title: string;
  piece: string; // short piece name, e.g. "stripe"
  op: string; // triggerName or actionName
  isTrigger: boolean;
  input: Record<string, unknown>;
  /** Earlier steps this one reads from, via {{step_N[...]}} expressions. */
  uses: string[];
  /** Connection ids it signs in with, via {{connections['id']}}. */
  connections: string[];
};

const REF = /\{\{\s*(step_\d+|trigger)\b/g;
const CONN = /\{\{\s*connections\['([^']+)'\]\s*\}\}/g;

function scan(input: unknown, re: RegExp): string[] {
  const text = JSON.stringify(input ?? {});
  return [...new Set([...text.matchAll(re)].map((m) => m[1]))];
}

/** Walks trigger → nextAction → … into a list. Branching types (ROUTER, LOOP) are not in the sample and are not followed. */
export function flattenFlow(flow: ApFlow): FlatStep[] {
  const out: FlatStep[] = [];
  let node: ApTrigger | ApAction | undefined = flow.trigger;
  while (node) {
    const isTrigger = node.name === "trigger";
    const s = node.settings as PieceSettings & { triggerName?: string; actionName?: string };
    out.push({
      index: out.length + 1,
      name: node.name,
      title: node.displayName,
      piece: s.pieceName.replace("@activepieces/piece-", ""),
      op: (isTrigger ? s.triggerName : s.actionName) ?? "",
      isTrigger,
      input: s.input,
      uses: scan(s.input, REF),
      connections: scan(s.input, CONN),
    });
    node = node.nextAction;
  }
  return out;
}
