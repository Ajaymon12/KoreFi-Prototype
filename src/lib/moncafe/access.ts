// What each step can read, and who it sends to (builder #9). Shared by the builder (step panel, canvas,
// publish check) and the publish route. A step that sends or calls someone needs the owner's approval before
// it goes live: Publish records a fingerprint of each approved step, and any later change to that step
// (recipient, message, anything in it) asks again. KoreFi's own ready-made agents start approved.
import { toSteps, type FlowDefinition, type Step } from "./pieces";

export type Access = {
  /** What the step can see, in plain words. */
  reads: string[];
  /** Who or where it sends to; set only for steps that need the owner's approval. */
  sends?: string;
  /** What it changes inside KoreFi (no approval: it's the owner's own view). */
  updates?: string;
};

const isRef = (v: unknown) => typeof v === "string" && v.includes("{{");
const who = (v: unknown, fallback: string) => {
  const s = String(v ?? "").trim();
  if (!s) return fallback;
  if (isRef(s)) return "people picked by an earlier step";
  if (s === "manager") return "the manager";
  if (s === "owner") return "you";
  return s;
};

/** An AI Agent step's data, by tool group (server/agent toolGroups): a preset or the owner's own pick ("sales,base"). */
export const AGENT_GROUPS = [
  { id: "sales", label: "Sales, chargebacks and costs", reads: ["Sales", "Chargebacks", "Costs"] },
  { id: "labor", label: "Labor and staff", reads: ["Labor and timesheets", "Staff"] },
  { id: "base", label: "My restaurant (outlets, managers, menu, rules)", reads: ["My restaurant"] },
] as const;
const PRESETS: Record<string, string[]> = { all: ["sales", "labor", "base"], sales: ["sales", "base"], labor: ["labor", "base"] };
export function agentGroups(v: unknown): string[] {
  const s = String(v ?? "all");
  if (PRESETS[s]) return PRESETS[s];
  const picked = s.split(",").map((x) => x.trim()).filter((x) => AGENT_GROUPS.some((g) => g.id === x));
  return picked.length ? picked : PRESETS.all;
}
const agentReads = (v: unknown) => AGENT_GROUPS.filter((g) => agentGroups(v).includes(g.id)).flatMap((g) => g.reads);
export const DASHBOARDS: Record<string, string> = { stores: "Payout reconciliation", chargebacks: "Chargebacks", pnl: "Daily P&L", schedule: "Staff schedule", leakage: "Labor leakage", forecast: "Labor forecast", payroll: "Payroll check", inventory: "Stock & orders", payouts: "Payout check" };
const FROM_EARLIER = "Data from earlier steps";

/** The step's access. `trigger`: the first step. */
export function accessOf(s: Pick<Step, "piece" | "op" | "input">): Access {
  const i = s.input ?? {};
  const sheet = (what: string) => (i.stands_in_for ? `${what} (Google Sheet standing in for ${String(i.stands_in_for)})` : `${what} (Google Sheet)`);
  switch (`${s.piece}/${s.op}`) {
    case "telegram-bot/new_message":
      return { reads: ["Messages sent to your Telegram bot"] };
    case "korefi/new_file":
      return { reads: ["Files sent to KoreFi"] };
    case "korefi/threshold":
      return { reads: ["The figure it watches (sales, chargebacks or overtime)"] };
    case "http/webhook":
      return { reads: ["Web requests sent to the agent's private address"] };
    case "telegram-bot/read_message":
      return { reads: ["The message that started the run"] };
    case "google-sheets/get_rows":
      return { reads: [sheet("Rows")] };
    case "google-sheets/get_staff_records":
      return { reads: [sheet("Past shifts")] };
    case "korefi/get_chargebacks":
      return { reads: ["Chargebacks"] };
    case "korefi/get_store_payouts":
    case "korefi/get_store_errors":
    case "korefi/get_store_promos":
    case "korefi/get_store_alerts":
      return { reads: ["Your delivery apps' payout reports"] };
    case "korefi/get_app_payouts":
      return { reads: ["Delivery apps' payout reports (sample data for now)"] };
    case "korefi/get_pos_orders":
      return { reads: ["Delivery orders in the POS (sample data for now)"] };
    case "korefi/match_orders":
      return { reads: [FROM_EARLIER, "Chargebacks"] };
    case "korefi/get_sales":
      return { reads: ["Sales"] };
    case "korefi/build_pnl":
      return { reads: [FROM_EARLIER, "Your cost settings"] };
    case "korefi/build_schedule":
      return { reads: [FROM_EARLIER, "My restaurant (hours, labor limits)"] };
    case "korefi/get_order_list":
      return { reads: ["Order list and suppliers"] };
    case "korefi/get_timesheets":
      return { reads: ["Clock-ins"] };
    case "korefi/check_payroll":
    case "korefi/find_leakage":
    case "korefi/forecast_labor":
    case "korefi/watch_overtime":
      return { reads: [FROM_EARLIER, "Pay rates and labor limits"] };
    case "scheduling/get_staff":
      return i.source === "ask" ? { reads: ["Staff and availability"], sends: "the manager on Telegram, asking for the staff file" } : { reads: ["Staff and availability (scheduling app)"] };
    case "scheduling/get_shifts":
      return { reads: ["Shifts (scheduling app)"] };
    case "ai/agent":
      return { reads: [...agentReads(i.tools), ...(i.data ? [FROM_EARLIER] : [])] };
    case "korefi/update_dashboard":
      return { reads: [FROM_EARLIER], updates: `Your ${DASHBOARDS[String(i.dashboard)] ?? "KoreFi"} dashboard` };
    // Steps that reach people: these need the owner's approval.
    case "telegram-bot/send_text_message":
      return { reads: [FROM_EARLIER], sends: isRef(i.chat_id) ? "the Telegram chat that messaged the agent" : String(i.chat_id ?? "").trim() ? `Telegram chat ${String(i.chat_id)}` : "your Telegram chat" };
    case "telegram-bot/ask_staff":
    case "telegram-bot/ask_delivery_check":
      return { reads: [FROM_EARLIER, "Staff contacts"], sends: "staff on shift, on Telegram" };
    case "telegram-bot/invite_staff":
      return { reads: [FROM_EARLIER, "Staff contacts"], sends: `staff in the schedule, on Telegram${i.only ? ` (only ${String(i.only)})` : ""}` };
    case "telegram-bot/tell_managers":
    case "telegram-bot/request_approval":
    case "telegram-bot/tell_no_count":
    case "telegram-bot/approve_order":
      return { reads: [FROM_EARLIER], sends: "the managers, on Telegram" };
    case "telegram-bot/ask_count":
      return { reads: [FROM_EARLIER, "Staff contacts"], sends: "staff on shift, on Telegram" };
    case "telegram-bot/ask_stock_list":
      return { reads: ["Stock items (My restaurant)", "Sales by item (POS)"], sends: "the outlet's manager, on Telegram (only when there's no stock list)" };
    case "gmail/send_order_emails":
      return { reads: [FROM_EARLIER], sends: "suppliers' orders, by email (the test inbox while testing)" };
    case "korefi/get_stock_items":
      return { reads: ["Stock items and suppliers (My restaurant)"] };
    case "korefi/get_menu_usage":
      return { reads: ["What each menu item uses (My restaurant)"] };
    case "korefi/get_sales_forecast":
      return { reads: ["Sales by item (POS)", "Big orders (My restaurant)"] };
    case "google-sheets/update_week_ahead":
      return { reads: [FROM_EARLIER], sends: "the Week ahead tab of the Daily Inventory Check sheet (rewritten every run)" };
    case "google-sheets/update_count_sheet":
      return { reads: [FROM_EARLIER], sends: "the Daily count and Orders by supplier tabs of the Daily Inventory Check sheet" };
    case "korefi/auto_cover":
      return { reads: ["Schedule", "Staff contacts"], sends: "staff, by Telegram and phone, to fill open shifts" };
    case "whatsapp/send_message":
      return { reads: [FROM_EARLIER], sends: `${who(i.to, "the manager")} by WhatsApp or text` };
    case "phone/call":
      return { reads: [FROM_EARLIER, "Staff phone numbers"], sends: `phone calls to ${who(i.to, "someone")}` };
    case "gmail/send_email":
      return { reads: [FROM_EARLIER, "Supplier emails"], sends: "suppliers, by email" };
    case "approval/ask":
      return { reads: [FROM_EARLIER], sends: `${who(i.to, "you")} on Telegram, with answer buttons` };
    case "http/send_request": {
      let host = "a web address";
      try {
        host = new URL(String(i.url)).host || host;
      } catch {}
      return { reads: [FROM_EARLIER], sends: isRef(i.url) ? "a web address from an earlier step" : host };
    }
    case "ai/ask":
    case "korefi/find_insights":
    case "korefi/find_on_shift":
    case "korefi/draft_orders":
    case "korefi/order_maths":
    case "korefi/supplier_recap":
      return { reads: [FROM_EARLIER] };
    default:
      return { reads: [] };
  }
}

/** The fingerprint an approval is for: the step's kind and everything in it. Any change asks again. */
export function fingerprint(s: Pick<Step, "piece" | "op" | "input">): string {
  const sorted = (v: unknown): unknown => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sorted((v as Record<string, unknown>)[k])])) : v);
  const text = JSON.stringify([s.piece, s.op, sorted(s.input ?? {})]);
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** The flow's steps that send to someone. */
export const sendingSteps = (def: FlowDefinition) => toSteps(def).filter((s) => accessOf(s).sends);

/** Steps that send and aren't approved as they are now. `approved`: step name → fingerprint (state.approved). */
export const needsApproval = (def: FlowDefinition, approved: Record<string, string> | undefined) => sendingSteps(def).filter((s) => approved?.[s.name] !== fingerprint(s));

/** The approvals to keep after publishing `def`: every sending step, as it is now. */
export const approvalsFor = (def: FlowDefinition) => Object.fromEntries(sendingSteps(def).map((s) => [s.name, fingerprint(s)]));

/** The whole flow in two lines: what it reads (deduplicated, earlier-step data left out) and who it sends to. */
export function accessSummary(def: FlowDefinition) {
  const steps = toSteps(def).map(accessOf);
  const reads = [...new Set(steps.flatMap((a) => a.reads).filter((r) => r !== FROM_EARLIER))];
  const sends = [...new Set(steps.map((a) => a.sends).filter(Boolean) as string[])];
  const updates = [...new Set(steps.map((a) => a.updates).filter(Boolean) as string[])];
  return { reads, sends, updates };
}

/** What still needs approval in `draft`. Steps live before approvals began count as approved until changed. */
export function pendingApproval(state: { approved?: Record<string, string>; published?: FlowDefinition } | undefined, draft: FlowDefinition) {
  return needsApproval(draft, state?.approved ?? (state?.published ? approvalsFor(state.published) : {}));
}

/** Who a sending step reaches and how, in short words for one line: "you, the managers and staff · Telegram and phone". */
export function reachOf(s: Pick<Step, "piece" | "op" | "input">): { who: string[]; via: string[] } | null {
  const i = s.input ?? {};
  const person = (v: unknown, fallback: string) => {
    const t = String(v ?? "").trim().toLowerCase();
    return !t ? fallback : t === "owner" ? "you" : /manager/.test(t) ? "the managers" : isRef(t) ? "staff" : t.startsWith("+") || /^\d/.test(t) ? "a phone number" : "staff";
  };
  switch (`${s.piece}/${s.op}`) {
    case "telegram-bot/send_text_message":
      return { who: [isRef(i.chat_id) ? "whoever messaged" : String(i.chat_id ?? "").trim() ? "a Telegram chat" : "you"], via: ["Telegram"] };
    case "telegram-bot/ask_staff":
    case "telegram-bot/ask_delivery_check":
    case "telegram-bot/invite_staff":
    case "telegram-bot/ask_count":
      return { who: ["staff"], via: ["Telegram"] };
    case "telegram-bot/tell_managers":
    case "telegram-bot/request_approval":
    case "telegram-bot/tell_no_count":
    case "telegram-bot/approve_order":
    case "telegram-bot/ask_stock_list":
      return { who: ["the managers"], via: ["Telegram"] };
    case "gmail/send_order_emails":
      return { who: ["suppliers"], via: ["email"] };
    case "korefi/auto_cover":
      return { who: ["staff"], via: ["Telegram", "phone"] };
    case "scheduling/get_staff":
      return i.source === "ask" ? { who: ["the managers"], via: ["Telegram"] } : null;
    case "whatsapp/send_message":
      return { who: [person(i.to, "the managers")], via: ["WhatsApp or text"] };
    case "phone/call":
      return { who: [person(i.to, "staff")], via: ["phone"] };
    case "gmail/send_email":
      return { who: ["suppliers"], via: ["email"] };
    case "approval/ask":
      return { who: [person(i.to, "you")], via: ["Telegram"] };
    case "http/send_request":
      return { who: ["a web address"], via: ["the web"] };
    default:
      return null;
  }
}

const and = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}`);

/** The flow's reach in one line, e.g. "Reaches you, the managers and staff by Telegram and phone". Null if it sends nothing. */
export function reachLine(def: FlowDefinition): string | null {
  const all = toSteps(def).map(reachOf).filter(Boolean) as { who: string[]; via: string[] }[];
  if (!all.length) return null;
  const who = [...new Set(all.flatMap((r) => r.who))].sort((a, b) => (a === "you" ? -1 : b === "you" ? 1 : 0));
  const via = [...new Set(all.flatMap((r) => r.via))];
  return `Reaches ${and(who)} by ${and(via)}`;
}
