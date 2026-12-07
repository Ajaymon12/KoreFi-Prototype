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
const sheetConn: Prop = { key: "auth", label: "Sheet", type: "connection", required: true, hint: "Which connected sheet this agent reads. Add sheets in Integrations → Google Sheets." };
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((d, i) => ({ value: String(i), label: d }));

export const PIECES: Piece[] = [
  {
    name: "schedule",
    title: "Schedule",
    blurb: "Starts the agent at set times.",
    version: "v0.1.16",
    category: "utility",
    actions: [],
    triggers: [
      {
        name: "every_week",
        title: "Every Week",
        blurb: "Starts the agent once a week, on the day and time you pick.",
        props: [
          { key: "day_of_the_week", label: "Day of the week", type: "select", required: true, default: "4", options: DAYS },
          { key: "hour", label: "Hour of the day (0–23)", type: "number", required: true, default: 8 },
          { key: "minute", label: "Minute", type: "number", default: 0 },
        ],
      },
      {
        name: "every_day",
        title: "Every Day",
        blurb: "Starts the agent once a day, at the time you pick.",
        props: [
          { key: "hour", label: "Hour of the day (0–23)", type: "number", required: true, default: 8 },
          { key: "minute", label: "Minute", type: "number", default: 0 },
        ],
      },
      {
        name: "every_x_minutes",
        title: "Every X Minutes",
        blurb: "Starts the agent every few minutes. Handy for testing.",
        props: [{ key: "minutes", label: "Frequency (minutes)", type: "number", required: true, default: 5 }],
      },
    ],
  },
  {
    name: "telegram-bot",
    title: "Telegram Bot",
    blurb: "Messages you on Telegram, and answers when you message it.",
    version: "v0.9.4",
    category: "apps",
    triggers: [
      {
        name: "new_message",
        title: "New Message",
        blurb: "Starts the agent when someone messages the bot, by text or voice note.",
        props: [conn],
      },
    ],
    actions: [
      {
        name: "read_message",
        title: "Read Message (text or voice)",
        blurb: "Turns the message into text. Typed messages stay as they are; voice notes are written out.",
        props: [conn, { key: "message", label: "Message", type: "text", required: true, default: "{{trigger['message']}}", hint: "The Telegram message to read, usually the trigger's." }],
      },
      {
        name: "send_text_message",
        title: "Send Text Message",
        blurb: "Sends a message from your bot.",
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
          { key: "invite_week", label: "“Invite staff” button", type: "text", hint: "Schedule only: the week to invite staff for, e.g. {{step_2['weekStart']}}. Blank leaves the button out." },
        ],
      },
    ],
  },
  {
    name: "google-sheets",
    title: "Google Sheets",
    blurb: "Reads rows from a Google Sheet you've connected.",
    version: "v0.1.0",
    category: "apps",
    triggers: [],
    actions: [
      {
        name: "get_rows",
        title: "Get Rows",
        blurb: "Reads the sheet's rows, using its first row as the column names. It can keep just yesterday and the same day last week.",
        props: [
          sheetConn,
          { key: "sheet_name", label: "Sheet (tab) name", type: "text", hint: "Blank reads the sheet's first tab." },
          {
            key: "days",
            label: "Rows",
            type: "select",
            default: "all",
            hint: "If the sheet doesn't have yesterday yet, its latest day is used instead.",
            options: [
              { value: "all", label: "All rows" },
              { value: "yesterday_vs_last_week", label: "Yesterday and the same day last week" },
            ],
          },
          { key: "date_column", label: "Date column", type: "text", default: "Date", hint: "The column with each row's date (2026-11-30 or 11/30/2026). Used by the Rows filter." },
        ],
      },
      {
        name: "get_staff_records",
        title: "Read Past Shifts",
        blurb: "Reads a sheet of past shifts and adds up how often each person covered a shift or didn't turn up. Sick days don't count.",
        props: [sheetConn, { key: "sheet_name", label: "Sheet (tab) name", type: "text", hint: "Blank reads the sheet's first tab. It needs the columns Name and What happened." }],
      },
    ],
  },
  {
    name: "korefi",
    title: "KoreFi",
    blurb: "Mon' Cafe's reports: sales, fees and chargebacks across its ten outlets.",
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
      // A new dashboard: docs/agent-dashboard-guidelines.md
      {
        name: "update_dashboard",
        title: "Update Dashboard",
        blurb: "Pins a KoreFi dashboard in the sidebar and refreshes it, with this run's summary on top, so the owner can open KoreFi and see all the data.",
        props: [
          {
            key: "dashboard",
            label: "Dashboard",
            type: "select",
            required: true,
            default: "chargebacks",
            options: [
              { value: "chargebacks", label: "Chargebacks" },
              { value: "pnl", label: "Daily P&L" },
              { value: "schedule", label: "Staff schedule" },
            ],
          },
          { key: "pin", label: "Pin to the sidebar", type: "select", default: "yes", options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No, just refresh it" }] },
          { key: "note", label: "Summary on top", type: "long_text", hint: "Usually the AI step's text, e.g. {{step_3['text']}}." },
          { key: "data", label: "Figures", type: "text", hint: "Daily P&L and Staff schedule: the Build step's output, e.g. {{step_3}}." },
          { key: "insights", label: "AI insights", type: "text", hint: "Staff schedule: the Find Insights step's items, e.g. {{step_4['items']}}. The dashboard works them out itself if blank." },
        ],
      },
      {
        name: "build_pnl",
        title: "Build P&L",
        blurb: "Yesterday's P&L from the Toast and delivery sheets: sales minus promotions, card fees, commission and chargebacks, then your food and staff cost settings. By channel, store and item, against the same day last week.",
        props: [
          { key: "toast", label: "Toast sales rows", type: "text", required: true, default: "{{step_1['rows']}}", hint: "Rows from the Toast sheet: Date, Outlet, Channel, Item, Unit price, Gross sales, Discounts, Processing fees." },
          { key: "delivery", label: "Delivery order rows", type: "text", required: true, default: "{{step_2['rows']}}", hint: "Rows from the delivery sheet: Date, App, Outlet, Items, Items subtotal, Promotion, Commission, Error charge." },
          { key: "food_pct", label: "Food & drink (% of sales)", type: "number", default: 30, hint: "Ingredients, drinks and packaging. Typical: 28–35%. Also set from Telegram (“food 32%”) or the P&L page." },
          {
            key: "staff_mode",
            label: "Staff cost",
            type: "select",
            default: "pct",
            hint: "Wages, payroll tax and benefits. Taken off the total only, not per channel. Also set from Telegram (“staff 28%”) or the P&L page.",
            options: [
              { value: "pct", label: "A % of sales" },
              { value: "month", label: "A fixed amount per store, per month" },
            ],
          },
          { key: "staff_pct", label: "Staff (% of sales)", type: "number", default: 30, hint: "Used when Staff cost is a % of sales. Typical: 25–35%." },
          { key: "staff_month", label: "Staff ($ per store, per month)", type: "number", hint: "Used when Staff cost is a fixed amount. Spread evenly over the month's days." },
        ],
      },
      {
        name: "build_schedule",
        title: "Build Schedule",
        blurb: "A week's shifts for every outlet, from the staff list and the hours, staff per shift and rules in Settings. Shifts nobody can take within the rules stay open.",
        props: [
          { key: "staff", label: "Staff list rows", type: "text", required: true, default: "{{step_1['rows']}}", hint: "Rows from the Staff sheet: Name, Outlet, Role, Days, From, To, Max hours." },
          { key: "records", label: "Staff records", type: "text", default: "", hint: "From Read Past Shifts. Suggests the most reliable people first when someone can't work. Optional." },
          {
            key: "week",
            label: "Week",
            type: "select",
            default: "next",
            options: [
              { value: "next", label: "Next week (Mon–Sun)" },
              { value: "this", label: "This week (Mon–Sun)" },
            ],
          },
        ],
      },
      {
        name: "find_insights",
        title: "Find Insights",
        blurb: "What stands out in a new schedule, from past shifts: who could take an open shift, the days an outlet is often short, and who has almost no hours left. AI puts the most useful first.",
        props: [{ key: "schedule", label: "Schedule", type: "text", required: true, default: "{{step_3}}", hint: "The Build Schedule step's output." }],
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
    blurb: "Asks AI to write, summarise or answer.",
    version: "v0.2.0",
    category: "ai",
    triggers: [],
    actions: [
      {
        name: "ask",
        title: "Ask AI",
        blurb: "Asks AI using your instructions, and passes on what it writes.",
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
    blurb: "Calls another app's web address.",
    version: "v0.5.2",
    category: "utility",
    triggers: [],
    actions: [
      {
        name: "send_request",
        title: "Send HTTP Request",
        blurb: "Calls a web address and passes on what comes back.",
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

/** Required props left empty: the canvas marks the step "Incomplete" and Publish waits. A Telegram connection may be blank (uses the default bot); a sheet must be picked, since each agent reads its own. */
export function missing(s: Step, trigger = false): string[] {
  const op = opOf(s.piece, s.op, trigger);
  if (!op) return ["step"];
  return op.props.filter((p) => p.required && (p.type !== "connection" || (s.piece === "google-sheets" && !s.continueOnFailure)) && (s.input[p.key] === undefined || s.input[p.key] === "")).map((p) => p.label);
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
    id: "daily-pnl",
    skillId: "channel-pnl",
    name: "Daily operational P&L",
    blurb: "Every day at 8 AM: yesterday's Toast sales and delivery orders (Google Sheets) → P&L by channel, store and item → AI summary → Daily P&L dashboard + Telegram.",
    steps: [
      { name: "trigger", displayName: "Every day at 8 AM", piece: "schedule", op: "every_day", input: { hour: 8, minute: 0 } },
      { name: "step_1", displayName: "Read yesterday's Toast sales", piece: "google-sheets", op: "get_rows", input: { auth: "", days: "yesterday_vs_last_week", date_column: "Date" } },
      { name: "step_2", displayName: "Read yesterday's delivery orders", piece: "google-sheets", op: "get_rows", input: { auth: "", days: "yesterday_vs_last_week", date_column: "Date" } },
      { name: "step_3", displayName: "Build the P&L", piece: "korefi", op: "build_pnl", input: { toast: "{{step_1['rows']}}", delivery: "{{step_2['rows']}}", food_pct: 30, staff_mode: "pct", staff_pct: 30 } },
      {
        name: "step_4",
        displayName: "Write what stands out",
        piece: "ai",
        op: "ask",
        input: {
          instructions:
            "You are KoreFi's Daily P&L agent for a restaurant owner. The Telegram message already lists the day's sales, what was kept after fees, food and staff, each channel, each store and the best and weakest items. Your job is only the 'What stands out' part: at most 2 short lines, each under 22 words and starting with one emoji (📈 up, 📉 down, ➖ steady, 📍 store, 🍽 item, 🛵 delivery app). Line 1: how the day compares with the same day last week and the main reason (a channel, store or fee line). Line 2: one thing worth knowing, e.g. a delivery app keeping much less per sale than in store, only if it's notable. After the emoji write a normal sentence starting with a capital letter. Plain text, no markdown, no greeting, no figures already listed, dollar amounts like $1,234 with no cents. Don't suggest actions; KoreFi only reports.",
          prompt: "Mon' Cafe's P&L for {{step_3['dayLabel']}}, compared with {{step_3['compareLabel']}}:\n{{step_3}}",
        },
      },
      { name: "step_5", displayName: "Update the Daily P&L dashboard", piece: "korefi", op: "update_dashboard", input: { dashboard: "pnl", pin: "yes", note: "{{step_4['text']}}", data: "{{step_3}}" } },
      {
        name: "step_6",
        displayName: "Send to Telegram",
        piece: "telegram-bot",
        op: "send_text_message",
        input: {
          auth: "",
          chat_id: "",
          format: "html",
          text: "📊 <b>Daily P&amp;L</b>\n<i>{{step_3['fmt']['day']}}</i>{{step_3['fmt']['dayNote']}}\n\n💰 Sales: <b>{{step_3['fmt']['sales']}}</b>\n🧾 After fees: <b>{{step_3['fmt']['net']}}</b> ({{step_3['fmt']['fees']}} in promos, fees and chargebacks)\n🍳 After food: <b>{{step_3['fmt']['kept']}}</b>\n👥 After staff: <b>{{step_3['fmt']['profit']}}</b> · {{step_3['fmt']['margin']}} of sales\n{{step_3['fmt']['vsLastWeek']}}\n\n🛵 <b>By channel</b> (kept after fees and food)\n{{step_3['fmt']['channels']}}\n\n📍 <b>By store</b>\n{{step_3['fmt']['outlets']}}\n\n🏆 <b>Best items</b>\n{{step_3['fmt']['topItems']}}\n🐢 <b>Keeps the least</b>\n{{step_3['fmt']['bottomItems']}}\n\n💡 <b>What stands out</b>\n{{step_4['text']}}\n\n<i>{{step_3['fmt']['costs']}}</i>\n👉 Full dashboard: KoreFi → Dashboards → Daily P&amp;L",
        },
        retry: true,
      },
    ],
  },
  {
    id: "weekly-schedule",
    skillId: "schedule",
    name: "Schedule generation",
    blurb: "Every Thursday: the staff list (Google Sheets) → next week's shifts for every outlet → AI insights → Staff schedule dashboard + Telegram, where the manager invites staff.",
    steps: [
      { name: "trigger", displayName: "Every Thursday at 8 AM", piece: "schedule", op: "every_week", input: { day_of_the_week: "4", hour: 8, minute: 0 } },
      { name: "step_1", displayName: "Read the staff list", piece: "google-sheets", op: "get_rows", input: { auth: "", days: "all" } },
      { name: "step_2", displayName: "Read past shifts", piece: "google-sheets", op: "get_staff_records", input: { auth: "" }, continueOnFailure: true },
      { name: "step_3", displayName: "Build the schedule", piece: "korefi", op: "build_schedule", input: { staff: "{{step_1['rows']}}", records: "{{step_2['people']}}", week: "next" } },
      { name: "step_4", displayName: "Find insights", piece: "korefi", op: "find_insights", input: { schedule: "{{step_3}}" } },
      { name: "step_5", displayName: "Update the Staff schedule dashboard", piece: "korefi", op: "update_dashboard", input: { dashboard: "schedule", pin: "yes", note: "{{step_4['text']}}", data: "{{step_3}}", insights: "{{step_4['items']}}" } },
      {
        name: "step_6",
        displayName: "Send to Telegram",
        piece: "telegram-bot",
        op: "send_text_message",
        input: {
          auth: "",
          chat_id: "",
          format: "html",
          text: "🗓 <b>Staff schedule</b>\n<i>{{step_3['fmt']['week']}}</i>\n\n✅ {{step_3['fmt']['filled']}}\n👥 {{step_3['fmt']['staff']}}\n💰 Labor: {{step_3['fmt']['labor']}}\n{{step_3['fmt']['gaps']}}{{step_3['fmt']['busy']}}\n💡 <b>AI insights</b>\n{{step_4['text']}}\n\n👉 Full schedule: KoreFi → Dashboards → Staff schedule",
          invite_week: "{{step_3['weekStart']}}",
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
  dashboard?: { id: string; pinned: boolean; note: string; weeks: number; updatedAt: string; data?: unknown };
  /** Each step's output from the last test, for the Data Selector. */
  samples?: Record<string, unknown>;
  lastScheduledAt?: number;
};
export type ConnectionView = { id: string; piece: string; name: string; meta: { username?: string; defaultChatId?: string; defaultChatTitle?: string; sheetUrl?: string; staffChatId?: string; staffChatTitle?: string; managerChats?: Record<string, { id: string; title: string }>; plays?: string }; created_at: string };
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
