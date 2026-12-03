// The pieces the Mon' Cafe engine can run, in Activepieces' shape: a piece has triggers and actions, each with
// typed props. Shared by the builder (forms, picker) and the engine (defaults). Values may hold {{…}} references
// to earlier steps, e.g. {{trigger['message']['text']}} or {{step_2['text']}}.

export type PropType = "text" | "long_text" | "number" | "select" | "connection" | "chat";
export type Prop = { key: string; label: string; type: PropType; required?: boolean; hint?: string; options?: { value: string; label: string }[]; default?: string | number };
export type Op = { name: string; title: string; blurb: string; props: Prop[] };
/** Picker tabs, as in Activepieces' step picker. */
export type Category = "ai" | "apps" | "utility";
export type Piece = { name: string; title: string; blurb: string; version: string; category: Category; triggers: Op[]; actions: Op[] };

const conn: Prop = { key: "auth", label: "Connection", type: "connection", required: true, hint: "Telegram bot to use. Connect one in Integrations → Telegram." };
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((d, i) => ({ value: String(i), label: d }));

export const PIECES: Piece[] = [
  {
    name: "schedule",
    title: "Schedule",
    blurb: "Trigger a flow on a fixed schedule.",
    version: "v0.1.16",
    category: "utility",
    actions: [],
    triggers: [
      {
        name: "every_week",
        title: "Every Week",
        blurb: "Triggers the flow once a week, on a set day and time (your Mac's time zone, while the dev server runs).",
        props: [
          { key: "day_of_the_week", label: "Day of the week", type: "select", required: true, default: "4", options: DAYS },
          { key: "hour", label: "Hour of the day (0–23)", type: "number", required: true, default: 8 },
          { key: "minute", label: "Minute", type: "number", default: 0 },
        ],
      },
      {
        name: "every_day",
        title: "Every Day",
        blurb: "Triggers the flow once a day at a set time.",
        props: [
          { key: "hour", label: "Hour of the day (0–23)", type: "number", required: true, default: 8 },
          { key: "minute", label: "Minute", type: "number", default: 0 },
        ],
      },
      {
        name: "every_x_minutes",
        title: "Every X Minutes",
        blurb: "Triggers the flow every few minutes. Handy for testing.",
        props: [{ key: "minutes", label: "Frequency (minutes)", type: "number", required: true, default: 5 }],
      },
    ],
  },
  {
    name: "telegram-bot",
    title: "Telegram Bot",
    blurb: "Send messages and react to messages with a Telegram bot.",
    version: "v0.9.4",
    category: "apps",
    triggers: [
      {
        name: "new_message",
        title: "New Message",
        blurb: "Triggers when someone messages the bot, by text or voice note. Output: {{trigger['message']['text']}} (or ['voice'] for a voice note), {{trigger['message']['chat']['id']}}.",
        props: [conn],
      },
    ],
    actions: [
      {
        name: "read_message",
        title: "Read Message (text or voice)",
        blurb: "Turns the incoming message into text: typed text as it is, voice notes transcribed by Gemini. Output: {{step_N['text']}}, and {{step_N['heard']}} to quote a voice note back.",
        props: [conn, { key: "message", label: "Message", type: "text", required: true, default: "{{trigger['message']}}", hint: "The Telegram message to read, usually the trigger's." }],
      },
      {
        name: "send_text_message",
        title: "Send Text Message",
        blurb: "Sends a text message from the bot.",
        props: [
          conn,
          { key: "chat_id", label: "Chat Id", type: "chat", hint: "Blank sends to the connection's default chat. To reply, use {{trigger['message']['chat']['id']}}." },
          { key: "text", label: "Message", type: "long_text", required: true, hint: "Formatted: <b>bold</b>, <i>italic</i>. Inserted data is escaped for you." },
          {
            key: "format",
            label: "Format",
            type: "select",
            default: "html",
            options: [
              { value: "html", label: "Formatted (HTML: <b>, <i>)" },
              { value: "plain", label: "Plain text" },
            ],
          },
        ],
      },
    ],
  },
  {
    name: "korefi",
    title: "KoreFi",
    blurb: "Mon' Cafe's reports: sales, fees and chargebacks across its four outlets.",
    version: "v1.0.0",
    category: "apps",
    triggers: [],
    actions: [
      {
        name: "get_chargebacks",
        title: "Get Chargebacks",
        blurb: "Every chargeback the delivery apps charged, with what KoreFi won back, by outlet, app, item and reason.",
        props: [
          {
            key: "period",
            label: "Period",
            type: "select",
            required: true,
            default: "last_week",
            hint: "Reports come in by full week, so the latest data is last Monday–Sunday.",
            options: [
              { value: "last_week", label: "Last week (Mon–Sun)" },
              { value: "last_month", label: "Last month" },
              { value: "last_4_weeks", label: "Last 4 weeks" },
              { value: "last_13_weeks", label: "Last 13 weeks" },
              { value: "since_last_month", label: "Since the 1st of last month" },
            ],
          },
        ],
      },
      {
        name: "update_dashboard",
        title: "Update Dashboard",
        blurb: "Pins a KoreFi dashboard in the sidebar and refreshes it, with this run's summary on top, so the owner can open KoreFi and see all the data.",
        props: [
          { key: "dashboard", label: "Dashboard", type: "select", required: true, default: "chargebacks", options: [{ value: "chargebacks", label: "Chargebacks" }] },
          { key: "pin", label: "Pin to the sidebar", type: "select", default: "yes", options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No, just refresh it" }] },
          { key: "note", label: "Summary on top", type: "long_text", hint: "Usually the AI step's text, e.g. {{step_3['text']}}." },
        ],
      },
      {
        name: "get_sales",
        title: "Get Sales Report",
        blurb: "Sales, fees, error charges and net by outlet and channel.",
        props: [
          {
            key: "period",
            label: "Period",
            type: "select",
            required: true,
            default: "yesterday",
            options: [
              { value: "yesterday", label: "Yesterday" },
              { value: "today", label: "Today so far" },
              { value: "last_7_days", label: "Last 7 days" },
              { value: "last_week", label: "Last week (Mon–Sun)" },
              { value: "last_month", label: "Last month" },
              { value: "since_last_month", label: "Since the 1st of last month (day by day)" },
            ],
          },
        ],
      },
    ],
  },
  {
    name: "ai",
    title: "AI",
    blurb: "Ask an AI model (Gemini or OpenCode) to write, summarise or answer.",
    version: "v0.2.0",
    category: "ai",
    triggers: [],
    actions: [
      {
        name: "ask",
        title: "Ask AI",
        blurb: "Sends a prompt to your AI and returns {{step_N['text']}}.",
        props: [
          { key: "instructions", label: "Instructions", type: "long_text", hint: "Who the AI is and how to answer." },
          { key: "prompt", label: "Prompt", type: "long_text", required: true, hint: "Insert earlier steps' data from the Data Selector." },
          { key: "model", label: "Model", type: "text", hint: "Blank uses AI_MODEL from .env.local." },
        ],
      },
    ],
  },
  {
    name: "http",
    title: "HTTP",
    blurb: "Send an HTTP request to any URL.",
    version: "v0.5.2",
    category: "utility",
    triggers: [],
    actions: [
      {
        name: "send_request",
        title: "Send HTTP Request",
        blurb: "Calls any URL and returns { status, body }.",
        props: [
          { key: "method", label: "Method", type: "select", default: "GET", options: ["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => ({ value: m, label: m })) },
          { key: "url", label: "URL", type: "text", required: true },
          { key: "body", label: "Body (JSON)", type: "long_text" },
        ],
      },
    ],
  },
];

export const pieceOf = (name: string) => PIECES.find((p) => p.name === name);
export const opOf = (piece: string, op: string, trigger: boolean) => (trigger ? pieceOf(piece)?.triggers : pieceOf(piece)?.actions)?.find((o) => o.name === op);

// ───────── Flow definition (Activepieces format, trimmed) ─────────

export type ErrorHandling = { retryOnFailure: { value: boolean }; continueOnFailure: { value: boolean } };
export type StepSettings = { pieceName: string; pieceVersion?: string; input: Record<string, unknown> };
export type FlowAction = { name: string; displayName: string; type: "PIECE"; valid?: boolean; settings: StepSettings & { actionName: string; errorHandlingOptions?: ErrorHandling }; nextAction?: FlowAction };
export type FlowTrigger = { name: "trigger"; displayName: string; type: "PIECE_TRIGGER"; valid?: boolean; settings: StepSettings & { triggerName: string }; nextAction?: FlowAction };
export type FlowDefinition = { trigger: FlowTrigger };

/** A step as the builder holds it: a flat list, turned back into the linked list on save. */
export type Step = { name: string; displayName: string; piece: string; op: string; input: Record<string, unknown>; retry?: boolean; continueOnFailure?: boolean };

export function toSteps(def: FlowDefinition): Step[] {
  const out: Step[] = [];
  const t = def.trigger;
  out.push({ name: "trigger", displayName: t.displayName, piece: t.settings.pieceName, op: t.settings.triggerName, input: t.settings.input });
  for (let a = t.nextAction; a; a = a.nextAction)
    out.push({ name: a.name, displayName: a.displayName, piece: a.settings.pieceName, op: a.settings.actionName, input: a.settings.input, retry: !!a.settings.errorHandlingOptions?.retryOnFailure.value, continueOnFailure: !!a.settings.errorHandlingOptions?.continueOnFailure.value });
  return out;
}

/** Steps → linked list. Actions are renamed step_1…N in order, and {{step_X}} references follow the renames. */
export function fromSteps(steps: Step[]): FlowDefinition {
  const [t, ...actions] = steps;
  const renames = new Map(actions.map((a, i) => [a.name, `step_${i + 1}`]));
  const fix = (input: Record<string, unknown>) => JSON.parse(JSON.stringify(input).replace(/\{\{\s*(step_\d+|new_\d+)/g, (m, n) => m.replace(n, renames.get(n) ?? n))) as Record<string, unknown>;
  let next: FlowAction | undefined;
  for (let i = actions.length - 1; i >= 0; i--) {
    const a = actions[i];
    next = {
      name: `step_${i + 1}`,
      displayName: a.displayName,
      type: "PIECE",
      valid: missing(a).length === 0,
      settings: { pieceName: a.piece, pieceVersion: pieceOf(a.piece)?.version, actionName: a.op, input: fix(a.input), errorHandlingOptions: { retryOnFailure: { value: !!a.retry }, continueOnFailure: { value: !!a.continueOnFailure } } },
      nextAction: next,
    };
  }
  return { trigger: { name: "trigger", displayName: t.displayName, type: "PIECE_TRIGGER", valid: missing(t, true).length === 0, settings: { pieceName: t.piece, pieceVersion: pieceOf(t.piece)?.version, triggerName: t.op, input: fix(t.input) }, nextAction: next } };
}

export function defaultsFor(op: Op): Record<string, unknown> {
  return Object.fromEntries(op.props.filter((p) => p.default !== undefined).map((p) => [p.key, p.default]));
}

/** Required props left empty: the canvas marks the step "Incomplete" and Publish waits. A connection may be blank (uses the default). */
export function missing(s: Step, trigger = false): string[] {
  const op = opOf(s.piece, s.op, trigger);
  if (!op) return ["step"];
  return op.props.filter((p) => p.required && p.type !== "connection" && (s.input[p.key] === undefined || s.input[p.key] === "")).map((p) => p.label);
}

// ───────── Templates ─────────

export type Template = { id: string; name: string; blurb: string; skillId?: string; steps: Step[] };

export const TEMPLATES: Template[] = [
  {
    id: "chargeback-recovery",
    skillId: "chargebacks",
    name: "Chargeback recovery",
    blurb: "Every Thursday: last week's and last month's chargebacks → AI summary → pinned dashboard + Telegram.",
    steps: [
      { name: "trigger", displayName: "Every Thursday at 8 AM", piece: "schedule", op: "every_week", input: { day_of_the_week: "4", hour: 8, minute: 0 } },
      { name: "step_1", displayName: "Get last week's chargebacks", piece: "korefi", op: "get_chargebacks", input: { period: "last_week" } },
      { name: "step_2", displayName: "Get last month's chargebacks", piece: "korefi", op: "get_chargebacks", input: { period: "last_month" } },
      {
        name: "step_3",
        displayName: "Write the update",
        piece: "ai",
        op: "ask",
        input: {
          instructions:
            "You are KoreFi's Chargeback recovery agent. The weekly Telegram message already lists last week's totals (charged, won back, in dispute), the top outlet, dish and reason, and last month's totals. Your job is only the 'What stands out' part: at most 2 short lines, each under 22 words and starting with one emoji (📈 up, 📉 down, ➖ steady, 📍 outlet, 🍽 dish, 🛵 app). Line 1: how last week compares with last month's usual week. Line 2: one thing worth knowing about an outlet, dish or app, only if it's notable. After the emoji write a normal sentence that starts with a capital letter (e.g. “➖ Last week was in line with a usual November week.”). Plain text, no markdown, no greeting, no figures already listed, dollar amounts like $1,234 with no cents. KoreFi's team disputes every chargeback, so don't suggest actions.",
          prompt: "Last week's chargebacks at Mon' Cafe:\n{{step_1}}\n\nLast month's chargebacks:\n{{step_2}}",
        },
      },
      { name: "step_4", displayName: "Update the pinned dashboard", piece: "korefi", op: "update_dashboard", input: { dashboard: "chargebacks", pin: "yes", note: "{{step_3['text']}}" } },
      {
        name: "step_5",
        displayName: "Send to Telegram",
        piece: "telegram-bot",
        op: "send_text_message",
        input: {
          auth: "",
          chat_id: "",
          format: "html",
          text: "🧾 <b>Chargeback recovery</b>\n<i>Week of {{step_1['fmt']['name']}}</i>\n\n💸 Charged back: <b>{{step_1['fmt']['charged']}}</b> · {{step_1['fmt']['count']}} orders\n✅ Won back: <b>{{step_1['fmt']['wonBack']}}</b>\n⏳ In dispute: <b>{{step_1['fmt']['beingDisputed']}}</b>\n\n📍 Top outlet: {{step_1['fmt']['topOutlet']}}\n🍽 Top dish: {{step_1['fmt']['topItem']}}\n❓ Top reason: {{step_1['fmt']['topReason']}}\n\n📅 <b>{{step_2['fmt']['name']}}</b>\n💸 {{step_2['fmt']['charged']}} charged · ✅ {{step_2['fmt']['wonBack']}} won back\n📊 Usual week: {{step_2['fmt']['weeklyAverage']}}\n\n💡 <b>What stands out</b>\n{{step_3['text']}}\n\n👉 Full dashboard: KoreFi → Dashboards → Chargebacks",
        },
        retry: true,
      },
    ],
  },
  {
    id: "daily-sales",
    name: "Morning sales summary",
    blurb: "Every day at 8 AM: yesterday's sales → AI summary → Telegram.",
    steps: [
      { name: "trigger", displayName: "Every day at 8 AM", piece: "schedule", op: "every_day", input: { hour: 8, minute: 0 } },
      { name: "step_1", displayName: "Get yesterday's sales", piece: "korefi", op: "get_sales", input: { period: "yesterday" } },
      {
        name: "step_2",
        displayName: "Write the summary",
        piece: "ai",
        op: "ask",
        input: {
          instructions: "You are KoreFi, a finance assistant for a restaurant owner, writing a Telegram message. Format: line 1 starts with ☀️ and gives yesterday's net sales. Then a blank line and 3 to 4 short lines, each starting with an emoji (🏆 best outlet, 🐢 weakest outlet, 🛵 delivery apps, 💸 fees or error charges) with one figure each. No markdown, no greeting, under 70 words, $ amounts with no cents.",
          prompt: "Here is Mon' Cafe's sales report as JSON:\n{{step_1}}",
        },
      },
      { name: "step_3", displayName: "Send to Telegram", piece: "telegram-bot", op: "send_text_message", input: { auth: "", chat_id: "", text: "{{step_2['text']}}" } },
    ],
  },
  {
    id: "ask-on-telegram",
    name: "Ask KoreFi on Telegram",
    blurb: "Text or voice-message the bot a question → it reads this week's sales and chargebacks → AI answers in the same chat.",
    steps: [
      { name: "trigger", displayName: "New Telegram message", piece: "telegram-bot", op: "new_message", input: { auth: "" } },
      { name: "step_1", displayName: "Read the question (text or voice)", piece: "telegram-bot", op: "read_message", input: { auth: "", message: "{{trigger['message']}}" } },
      { name: "step_2", displayName: "Get sales since last month", piece: "korefi", op: "get_sales", input: { period: "since_last_month" } },
      { name: "step_3", displayName: "Get chargebacks since last month", piece: "korefi", op: "get_chargebacks", input: { period: "since_last_month" } },
      {
        name: "step_4",
        displayName: "Answer the question",
        piece: "ai",
        op: "ask",
        input: {
          instructions:
            "You are KoreFi, answering a restaurant owner on Telegram. The question may be a transcribed voice note, so read past small transcription slips. Answer only from the data given. Format for a phone: line 1 is the direct answer in one sentence, starting with one fitting emoji. Then a blank line and at most 4 short lines, each starting with an emoji (💰 sales, 🧾 chargebacks, 📍 outlet, 📅 day or week, 🛵 delivery app, ✅ won back, ⏳ in dispute) and holding one figure. No markdown (no ** or #), no tables, no greeting, under 70 words in all, dollar amounts with thousands commas and no cents (e.g. $12,468), outlet names as written in the data. For “last week” use the last full Monday–Sunday; for “last month” use the previous calendar month; add up byDay or byWeek as needed. If the data can't answer it (older periods, labour, food cost, payouts), say so in one line and say what you can answer. Don't suggest actions for the owner; KoreFi's team handles fixes.",
          prompt: "Today is {{trigger['message']['date']}} (Unix time). Question: {{step_1['text']}}\n\nMon' Cafe's sales, day by day, since the 1st of last month:\n{{step_2}}\n\nChargebacks since the 1st of last month, by week (the latest full week is last week):\n{{step_3}}",
        },
      },
      { name: "step_5", displayName: "Reply in the chat", piece: "telegram-bot", op: "send_text_message", input: { auth: "", chat_id: "{{trigger['message']['chat']['id']}}", text: "{{step_1['heard']}}{{step_4['text']}}" }, retry: true },
    ],
  },
  {
    id: "blank",
    name: "Start from scratch",
    blurb: "A trigger and nothing else.",
    steps: [{ name: "trigger", displayName: "Every Day", piece: "schedule", op: "every_day", input: { hour: 8, minute: 0 } }],
  },
];

// ───────── API shapes (what the browser sees; no secrets) ─────────

/** Engine bookkeeping kept in mc_flows.state (jsonb), so no schema change is needed. */
export type FlowState = {
  /** The version that runs on its own. `definition` is the draft the builder edits. */
  published?: FlowDefinition;
  publishedAt?: string;
  /** The KoreFi agent this flow is (e.g. "chargebacks"), shown on the Agents page. */
  skillId?: string;
  /** The dashboard the flow keeps pinned (korefi → Update Dashboard). */
  dashboard?: { id: string; pinned: boolean; note: string; weeks: number; updatedAt: string };
  /** Each step's output from the last test, for the Data Selector. */
  samples?: Record<string, unknown>;
  lastScheduledAt?: number;
};
export type ConnectionView = { id: string; piece: string; name: string; meta: { username?: string; defaultChatId?: string; defaultChatTitle?: string }; created_at: string };
export type FlowView = { id: string; name: string; enabled: boolean; definition: FlowDefinition; state: FlowState; updated_at: string; created_at: string };
export type StepRun = { name: string; title: string; status: "succeeded" | "failed" | "skipped"; input?: unknown; output?: unknown; error?: string; ms: number; attempts?: number };
export type RunView = { id: string; flow_id: string; status: "running" | "succeeded" | "failed"; trigger: string; steps: StepRun[]; error: string | null; started_at: string; finished_at: string | null };
export type StatusView = { db: boolean; dbError?: string; ai: boolean; model: string; engine: boolean };

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const clock = (h: unknown, m: unknown) => {
  const hh = Number(h) || 0;
  return `${hh % 12 || 12}:${String(Number(m) || 0).padStart(2, "0")} ${hh < 12 ? "AM" : "PM"}`;
};
/** "Every Thursday, 8:00 AM" · "Daily, 8:00 AM" · "When the bot gets a message", for cards and the agent page. */
export function triggerLabel(def: FlowDefinition): string {
  const s = def.trigger.settings;
  if (s.pieceName === "schedule" && s.triggerName === "every_week") return `Every ${DAY_NAMES[Number(s.input.day_of_the_week ?? 4)]}, ${clock(s.input.hour, s.input.minute)}`;
  if (s.pieceName === "schedule" && s.triggerName === "every_day") return `Daily, ${clock(s.input.hour, s.input.minute)}`;
  if (s.pieceName === "schedule") return `Every ${s.input.minutes ?? 5} min`;
  if (s.pieceName === "telegram-bot") return "When the bot gets a message";
  return s.triggerName;
}

/** JSON with sorted keys: Postgres jsonb reorders keys, so plain JSON.stringify can't compare a stored flow with a draft. */
const canon = (v: unknown): string =>
  v === null || typeof v !== "object" ? JSON.stringify(v) ?? "null" : Array.isArray(v) ? `[${v.map(canon).join(",")}]` : `{${Object.keys(v as object).filter((k) => (v as Record<string, unknown>)[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(",")}}`;
export const sameFlow = (a?: FlowDefinition, b?: FlowDefinition) => !!a && !!b && canon(a) === canon(b);

/** Not published, or the draft differs from what runs: "You have unpublished changes". */
export const hasDraftChanges = (f: FlowView) => !sameFlow(f.state?.published, f.definition);
