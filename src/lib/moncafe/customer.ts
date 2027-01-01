// What a restaurant other than the demo can build with. Most KoreFi steps read Mon' Cafe's made-up data, or send through
// accounts only it has (server/org), so elsewhere only the steps that really work are offered: by the builder's
// pickers, "Edit with chat" and the Claude connector. Safe in the browser.
import { PIECES, TEMPLATES, opOf, pieceOf, type Op, type Piece, type Step, type Template } from "./pieces";

const WORKS = new Set([
  "schedule/every_week",
  "schedule/every_day",
  "schedule/every_month",
  "schedule/every_x_minutes",
  "telegram-bot/new_message",
  "telegram-bot/read_message",
  "telegram-bot/send_text_message",
  "google-sheets/get_rows",
  "korefi/get_sales",
  "ai/ask",
  "ai/agent",
  "whatsapp/send_message",
  "approval/ask",
  "http/webhook",
  "http/send_request",
]);

/** Settings that only mean something to the demo, or to whoever runs the server. */
const HIDDEN_PROPS = new Set(["model", "invite_week", "tools"]);
const PIECE_WORDS: Record<string, Partial<Piece>> = {
  korefi: { blurb: "Your payout reports and the sales you've uploaded." },
  whatsapp: { title: "Text message", blurb: "Texts people from your Sendblue number." },
  approval: { title: "Ask first", blurb: "Asks you a question on Telegram, with buttons, and pauses the run until you answer." },
};
const OP_WORDS: Record<string, { blurb?: string; hints?: Record<string, string> }> = {
  "korefi/get_sales": { blurb: "The sales you've uploaded: orders, gross, discounts, refunds and net, by outlet and channel." },
  "ai/agent": { blurb: "Tell it the job in plain English. It looks up what it needs in your uploaded sales and your restaurant's details, then writes the answer. Any figure it can't trace is flagged on the run." },
  "whatsapp/send_message": { blurb: "Sends a text message to you, or to a phone number.", hints: { to: "“manager” is your own phone, the one you gave when you connected Sendblue. Or a number with its country code.", text: "Plain text. Bold and italic don't show in a text message." } },
  "approval/ask": { blurb: "Sends you a question on Telegram with a button per answer, then pauses the run until you tap one (or the time runs out). Later steps can use the answer with “Only run this step if”.", hints: { to: "“owner” is you." } },
};

function reworded(p: Piece, o: Op): Op {
  const w = OP_WORDS[`${p.name}/${o.name}`];
  return { ...o, ...(w?.blurb && { blurb: w.blurb }), props: o.props.filter((x) => !HIDDEN_PROPS.has(x.key)).map((x) => (w?.hints?.[x.key] ? { ...x, hint: w.hints[x.key] } : x)) };
}
/** One for each agent: `dash-<value>` in lib/mvp3/accounts OWN_DASHES. */
const OWN_BOARDS = [{ value: "stores", label: "Payout reconciliation" }, { value: "offers", label: "Promos" }, { value: "alerts", label: "Unusual days" }];
/** KoreFi steps that read what only a customer has: their stores' payout reports. */
const OWN_STEPS: Op[] = [
  { name: "get_store_payouts", title: "Get Store Payouts", blurb: "The last full week in your delivery payout reports: the share of sales each store was paid, the stores under 60% and the biggest drop.", props: [] },
  { name: "get_store_errors", title: "Get Error Charges", blurb: "The last full week's error charges and refunds in your delivery payout reports, less anything won back, by store and app.", props: [] },
  { name: "get_store_promos", title: "Get Offers and Ads", blurb: "What offers and ads cost in the last full week of your delivery reports, by store, how DoorDash's offers compare, and Uber Eats orders with a free item and without.", props: [] },
  { name: "get_store_alerts", title: "Find Unusual Days", blurb: "Checks the newest seven days in your delivery payout reports for stores with far lower sales, far higher ad spend or a far lower payout than usual.", props: [] },
  {
    name: "update_dashboard",
    title: "Update Dashboard",
    blurb: "Keeps this run's summary with your dashboard.",
    props: [
      { key: "dashboard", label: "Dashboard", type: "select", required: true, default: "stores", options: OWN_BOARDS },
      { key: "note", label: "Summary", type: "long_text", hint: "Usually an earlier step's summary, e.g. {{step_1['summary']}}." },
    ],
  },
];
const CUSTOMER_PIECES: Piece[] = PIECES.map((p) => {
  const keep = (l: Op[]) => l.filter((o) => WORKS.has(`${p.name}/${o.name}`)).map((o) => reworded(p, o));
  return { ...p, ...PIECE_WORDS[p.name], triggers: keep(p.triggers), actions: [...keep(p.actions), ...(p.name === "korefi" ? OWN_STEPS : [])] };
}).filter((p) => p.triggers.length || p.actions.length);

/** The steps on offer. `customer`: any restaurant but the demo. */
export const piecesFor = (customer: boolean): Piece[] => (customer ? CUSTOMER_PIECES : PIECES);
/** A step's kind as this restaurant sees it. One it can't use is still described, so an odd step can be read and changed. */
export const opFor = (customer: boolean, piece: string, op: string, trigger: boolean): Op | undefined => {
  const p = customer ? CUSTOMER_PIECES.find((x) => x.name === piece) : undefined;
  return (trigger ? p?.triggers : p?.actions)?.find((o) => o.name === op) ?? opOf(piece, op, trigger);
};
export const pieceFor = (customer: boolean, piece: string): Piece | undefined => (customer ? CUSTOMER_PIECES.find((x) => x.name === piece) : undefined) ?? pieceOf(piece);

const telegram = (name: string, text: string, chat = ""): Step => ({ name, displayName: "Send it to me", piece: "telegram-bot", op: "send_text_message", input: { auth: "", chat_id: chat, format: "html", text }, retry: true });
const PLAIN = "Plain text for a phone: no markdown, no greeting.";

const CUSTOMER_TEMPLATES: Template[] = [
  {
    id: "my-opening",
    name: "Opening checklist",
    blurb: "Every morning at 7 AM, sends you your opening checklist.",
    steps: [
      { name: "trigger", displayName: "Every day at 7 AM", piece: "schedule", op: "every_day", input: { hour: 7, minute: 0 } },
      {
        name: "step_1",
        displayName: "Write the checklist",
        piece: "ai",
        op: "ask",
        input: {
          instructions: `You write the restaurant's morning message. Use only the opening checklist in the knowledge base, in its order and its words. One task per line, each starting with ☐. Line 1 is ☀️ and “Good morning. Before opening:”. If there is no opening checklist there, say only that none has been added in KoreFi yet. Never make up a task. ${PLAIN}`,
          prompt: "Write today's opening checklist message.",
        },
      },
      telegram("step_2", "{{step_1['text']}}"),
    ],
  },
  {
    id: "my-weekly-sales",
    name: "Weekly sales summary",
    blurb: "Every Monday at 9 AM, sums up last week's sales from what you've uploaded and sends it to you.",
    steps: [
      { name: "trigger", displayName: "Every Monday at 9 AM", piece: "schedule", op: "every_week", input: { day_of_the_week: "1", hour: 9, minute: 0 } },
      { name: "step_1", displayName: "Get last week's sales", piece: "korefi", op: "get_sales", input: { period: "last_week" } },
      {
        name: "step_2",
        displayName: "Write the summary",
        piece: "ai",
        op: "ask",
        input: {
          instructions: `You write a restaurant owner's weekly sales message. Line 1 starts with 📊 and gives the week and its net sales. Then a blank line and 2 to 4 short lines, one figure each: the best outlet (only if there is more than one), the biggest channel, the best day, and discounts and refunds if there are any. Use only figures in the report. If some days are missing, say which. $ amounts with no cents, under 70 words. ${PLAIN}`,
          prompt: "The sales report:\n{{step_1}}",
        },
      },
      telegram("step_3", "{{step_2['text']}}"),
    ],
  },
  {
    id: "my-ask",
    name: "Ask about my restaurant",
    blurb: "Message your Telegram bot a question, by text or voice. It answers from your recipes, menu, hours and how-tos.",
    steps: [
      { name: "trigger", displayName: "New Telegram message", piece: "telegram-bot", op: "new_message", input: { auth: "" } },
      { name: "step_1", displayName: "Read the question", piece: "telegram-bot", op: "read_message", input: { auth: "", message: "{{trigger['message']}}" } },
      {
        name: "step_2",
        displayName: "Answer the question",
        piece: "ai",
        op: "ask",
        input: {
          instructions: `You answer questions about the restaurant, only from its knowledge base. Copy amounts, times and temperatures exactly. If the answer isn't there, say KoreFi doesn't have it yet; never give a typical answer instead. Answer first, then at most 6 short lines. ${PLAIN}`,
          prompt: "{{step_1['text']}}",
        },
      },
      { ...telegram("step_3", "{{step_1['heard']}}{{step_2['text']}}", "{{trigger['message']['chat']['id']}}"), displayName: "Reply in the chat" },
    ],
  },
  { ...TEMPLATES.find((t) => t.id === "blank")!, blurb: "An empty workflow. Add steps yourself, or tell Kori what you want in “Change with Kori”." },
];
const thursday: Step = { name: "trigger", displayName: "Every Thursday at 8 AM", piece: "schedule", op: "every_week", input: { day_of_the_week: "4", hour: 8, minute: 0 } };
const daily: Step = { name: "trigger", displayName: "Every day at 8 AM", piece: "schedule", op: "every_day", input: { hour: 8, minute: 0 } };
const ownAgent = (skillId: string, name: string, blurb: string, step: string, op: string, board: "stores" | "offers" | "alerts", when = thursday): Template & { skillId: string; /** Its character in public/agents. */ art: string } => ({
  id: skillId,
  // The Promo character is only drawn at the small size (it's a vector, so it scales). Alerts has none of its own.
  art: skillId === "alerts" ? "korefi" : skillId === "promo" ? "small/promo" : skillId,
  skillId,
  name,
  blurb,
  steps: [
    when,
    { name: "step_1", displayName: step, piece: "korefi", op, input: {} },
    { name: "step_2", displayName: `Update the ${OWN_BOARDS.find((b) => b.value === board)!.label} dashboard`, piece: "korefi", op: "update_dashboard", input: { dashboard: board, pin: "no", note: "{{step_1['summary']}}" } },
  ],
});
/**
 * KoreFi's agents for a customer. Each restaurant has only the ones KoreFi switched on for it (server/agents switchOn),
 * so its Agents page never lists one it doesn't need. They send nothing: the result is on the agent and the dashboard.
 * There's no Chargeback agent yet: KoreFi's team sends that report, and the reasons and items need its source files.
 */
export const CUSTOMER_AGENTS = [
  ownAgent("payouts", "Payout agent", "Every week, shows how much of your delivery sales each store was paid, which are under 60%, where it dropped and what you're still owed.", "Read what the apps paid each store", "get_store_payouts", "stores"),
  ownAgent("promo", "Promo agent", "Every week, shows what offers and ads cost each store, and which offers cost the least for the sales they came with.", "Read what offers and ads cost", "get_store_promos", "offers"),
  ownAgent("alerts", "Alerts agent", "Every day, checks each store for low sales, high ad spend or a low payout compared with what's usual there.", "Look for unusual days", "get_store_alerts", "alerts", daily),
];
export const customerAgent = (skillId: string | undefined) => CUSTOMER_AGENTS.find((t) => t.skillId === skillId);
/** Ready-made workflows for a restaurant other than the demo: ones that work with what setup asks for. */
export const customerTemplates = () => CUSTOMER_TEMPLATES;

/** For someone with Sendblue and no Telegram, a ready-made workflow texts them instead. */
export const byText = (steps: Step[]): Step[] =>
  steps[0].piece === "telegram-bot" ? steps : steps.map((s) => (s.piece === "telegram-bot" && s.op === "send_text_message" ? { ...s, piece: "whatsapp", op: "send_message", input: { to: "manager", text: s.input.text } } : s));
