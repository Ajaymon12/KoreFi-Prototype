// The pieces the Mon' Cafe engine can run, in Activepieces' shape: a piece has triggers and actions, each with
// typed props. Shared by the builder (forms, picker) and the engine (defaults). Values may hold {{…}} references
// to earlier steps, e.g. {{trigger['message']['text']}} or {{step_2['text']}}.

import { SCHEDULING_APPS, appName } from "./knowledge";

export type PropType = "text" | "long_text" | "number" | "select" | "connection" | "chat";
export type Prop = { key: string; label: string; type: PropType; required?: boolean; hint?: string; options?: { value: string; label: string }[]; default?: string | number };
export type Op = { name: string; title: string; blurb: string; props: Prop[] };
/** Picker tabs, as in Activepieces' step picker. */
export type Category = "ai" | "apps" | "utility";
export type Piece = { name: string; title: string; blurb: string; version: string; category: Category; triggers: Op[]; actions: Op[] };

const conn: Prop = { key: "auth", label: "Connection", type: "connection", required: true, hint: "Telegram bot to use. Connect one in Integrations → Telegram." };
const sheetConn: Prop = { key: "auth", label: "Sheet", type: "connection", required: true, hint: "Which connected sheet this agent reads. Add sheets in Integrations → Google Sheets." };
/** "Ask me for a file": when the run reaches the step without a usable file, it asks in the KoreFi chat and Telegram and waits. */
/** Which scheduling app: blank is the restaurant's own (asked in the chat the first time). */
const appProp: Prop = { key: "app", label: "App", type: "select", default: "", options: [{ value: "", label: "Your restaurant's app" }, ...SCHEDULING_APPS.map((a) => ({ value: a.id, label: a.name }))] };
const askEveryRun: Prop = {
  key: "every_run",
  label: "When you've sent one already",
  type: "select",
  default: "no",
  options: [
    { value: "no", label: "Use it while it still fits (shifts: has today)" },
    { value: "yes", label: "Ask for a new one every run" },
  ],
  hint: "Only with Source: Ask me for a file.",
};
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
        name: "every_month",
        title: "Every Month",
        blurb: "Starts the agent once a month, on the day and time you pick. Short months use their last day.",
        props: [
          { key: "day_of_the_month", label: "Day of the month (1–31)", type: "number", required: true, default: 1 },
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
      // The Auto ordering agent's messages (server/ordering). They go out on Telegram, and on WhatsApp to staff and
      // managers who use it, like the rest of the schedule chat.
      {
        name: "ask_staff",
        title: "Ask Staff on Shift",
        blurb: "Messages one person on shift at each outlet in the staff chat: what's needed from today's suppliers, with the usual order. They reply in plain words: “whole milk 6, croissants 20”, “usual” or “nothing”.",
        props: [
          { key: "on_shift", label: "Who to ask", type: "text", required: true, hint: "Find Who's On Shift's outlets." },
          { key: "order_list", label: "Order list", type: "text", required: true, hint: "Get Order List's suppliers." },
        ],
      },
      {
        name: "invite_staff",
        title: "Invite Staff",
        blurb: "Sends everyone their shifts for the week, with Yes and No, in the staff chat on Telegram or WhatsApp. A no becomes a shift to cover.",
        props: [
          { key: "week", label: "Week", type: "text", required: true, hint: "Build Schedule's weekStart." },
          { key: "when", label: "Send", type: "select", options: [{ value: "now", label: "Now" }, { value: "manager", label: "When the manager taps Invite staff" }], default: "now", hint: "When the manager taps: the run waits for it, and staff answer for themselves (while testing, you tap for the bots in their own chats)." },
          { key: "only", label: "Staff", type: "text", hint: "Only these people, e.g. Nora Kim, Tessa Boyd, Leo Grant. Blank: everyone on Telegram." },
          { key: "manager", label: "Manager", type: "text", hint: "When the manager taps: who hears every answer, e.g. Elena Torres (their own Telegram chat)." },
        ],
      },
      {
        name: "tell_managers",
        title: "Tell the Managers",
        blurb: "Messages each outlet's manager only when something needs them: who didn't answer the stock check, or what didn't arrive. Otherwise it sends nothing.",
        props: [
          { key: "checks", label: "Stock checks", type: "text", required: true },
          {
            key: "about",
            label: "About",
            type: "select",
            default: "no_reply",
            options: [
              { value: "no_reply", label: "Who didn't answer the stock check" },
              { value: "missing", label: "What didn't arrive" },
            ],
          },
          { key: "day", label: "Today's stock checks", type: "text", hint: "What didn't arrive only: every check today, for the day's summary." },
        ],
      },
      {
        name: "request_approval",
        title: "Request Approval Message",
        blurb: "Sends each draft order to its outlet's manager with Approve, Order the usual and Skip buttons, then pauses the run until every manager has answered (or the time runs out: nothing is ordered).",
        props: [
          { key: "orders", label: "Orders", type: "text", required: true, hint: "Draft Orders' orders." },
          { key: "minutes", label: "Wait up to (minutes)", type: "number", default: 240 },
        ],
      },
      {
        name: "ask_delivery_check",
        title: "Ask Staff to Check the Delivery",
        blurb: "Asks whoever is on shift at the outlet now (else whoever ordered) to check the delivery against the order: “all here”, or what's missing.",
        props: [{ key: "orders", label: "Orders", type: "text", required: true }],
      },
      // The Inventory agent's messages (server/inventory).
      {
        name: "ask_count",
        title: "Ask for the Count",
        blurb: "“Count time”: asks one person on shift at each outlet to send the stock count, by voice or text, in the staff chat (and their bot's private chat). Each reply is heard, read and checked as it comes: units, odd numbers, what's still missing.",
        props: [
          { key: "on_shift", label: "Who to ask", type: "text", required: true, hint: "Find Who's On Shift's outlets." },
          { key: "items", label: "Stock items", type: "text", required: true, hint: "Get Stock Items' items." },
        ],
      },
      {
        name: "tell_no_count",
        title: "Tell the Manager Who Didn't Finish",
        blurb: "Only when a count ran out of time: tells the outlet's manager what wasn't counted. Otherwise it sends nothing.",
        props: [{ key: "counts", label: "Stock counts", type: "text", required: true }],
      },
      {
        name: "ask_stock_list",
        title: "Set Up the Stock List",
        blurb: "When My restaurant → Stock items is empty, asks the outlet's manager in Telegram for what they count and order. They answer however is easiest: a voice note, text, a photo of a supplier invoice, a PDF, an Excel file or a Google Sheet link. KoreFi works out how much to keep on hand from the sales, asks only for what it can't tell (price, supplier), and saves the list when they tap ✅ Looks right. Passes straight on when the list is already there.",
        props: [
          { key: "outlet", label: "Outlet", type: "text", default: "Hyde Park", hint: "Whose manager is asked, and whose sales set the keep levels." },
          { key: "minutes", label: "Wait up to (minutes)", type: "number", default: 60 },
        ],
      },
      {
        name: "approve_order",
        title: "Ask the Manager to Approve",
        blurb: "Sends each outlet's order check to its manager: 👍 Looks good, 🤔 What if the big order is confirmed (shows only what changes), Skip. Then the recap by supplier with Confirm and save drafts / Confirm and email. Pauses the run until every manager has answered.",
        props: [
          { key: "plans", label: "Orders", type: "text", required: true, hint: "Build the Supplier Recap's plans." },
          { key: "minutes", label: "Wait up to (minutes)", type: "number", default: 240 },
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
      {
        name: "update_week_ahead",
        title: "Update the Week Ahead Tab",
        blurb: "Rewrites the Week ahead tab of the Daily Inventory Check sheet for one outlet, laid out like the sample: each prep day's booked catering (firm), delivery-app and walk-in forecasts, total, what isn't confirmed yet (highlighted) and the share that's firm. Writes through the KoreFi Sheets writer (MONCAFE_SHEETS_WEBHOOK).",
        props: [
          { key: "sheet", label: "Google Sheet link", type: "text", required: true, hint: "The Sheets writer must run as someone who can edit it." },
          { key: "outlet", label: "Outlet", type: "text", default: "Hyde Park", hint: "The sheet is for one outlet, like the sample's one kitchen." },
          { key: "demand", label: "Sales forecast", type: "text", required: true, hint: "Get Sales Forecast's demand." },
        ],
      },
      {
        name: "update_count_sheet",
        title: "Update the Daily Count and Orders Tabs",
        blurb: "Rewrites the Daily count tab (each item's count against its buffer, the suggested and the approved cases) and the Orders by supplier tab (delivery time, order-by time, arrival day, total and the email ready to copy), laid out like the sample.",
        props: [
          { key: "sheet", label: "Google Sheet link", type: "text", required: true },
          { key: "outlet", label: "Outlet", type: "text", default: "Hyde Park" },
          { key: "counts", label: "Today's counts", type: "text", required: true, hint: "Ask for the Count's counts." },
        ],
      },
    ],
  },
  {
    name: "korefi",
    title: "KoreFi",
    blurb: "Mon' Cafe's reports: sales, fees and chargebacks across its ten outlets.",
    version: "v1.0.0",
    category: "apps",
    triggers: [
      {
        name: "new_file",
        title: "When a File Arrives",
        blurb: "Starts the agent when a staff list, today's shifts or an order list is sent in the KoreFi chat or to the Telegram bot. Output: the file's rows and what KoreFi read in it.",
        props: [
          {
            key: "kind",
            label: "Which file",
            type: "select",
            default: "any",
            options: [
              { value: "any", label: "Any of them" },
              { value: "staff", label: "Staff list" },
              { value: "shifts", label: "Today's shifts" },
              { value: "order-list", label: "Order list" },
            ],
          },
        ],
      },
      {
        name: "threshold",
        title: "When a Number Crosses a Line",
        blurb: "Checks a figure every 15 minutes and starts the agent when it goes past the line you set, once each time it crosses (not again until it has come back).",
        props: [
          {
            key: "metric",
            label: "Figure",
            type: "select",
            required: true,
            default: "sales_change",
            options: [
              { value: "sales_change", label: "Yesterday's net sales vs the same day last week (%)" },
              { value: "net_sales", label: "Yesterday's net sales ($)" },
              { value: "chargebacks_week", label: "Chargebacks last week ($)" },
              { value: "overtime_people", label: "People going into overtime this week" },
            ],
          },
          {
            key: "check",
            label: "Starts when it is",
            type: "select",
            default: "less_than",
            options: [
              { value: "less_than", label: "Below the line" },
              { value: "more_than", label: "Above the line" },
            ],
          },
          { key: "value", label: "Line", type: "number", required: true, default: -15, hint: "e.g. -15 for sales down more than 15%, 300 for chargebacks over $300, 0 for anyone going into overtime." },
        ],
      },
    ],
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
      // Payout reconciliation (server/payouts).
      {
        name: "get_app_payouts",
        title: "Get App Payouts",
        blurb: "Last week's payout reports from DoorDash, Uber Eats and Grubhub: orders, sales, commission, promotions, ads, error charges and what each app paid.",
        props: [],
      },
      {
        name: "get_pos_orders",
        title: "Get POS Orders",
        blurb: "Last week's delivery orders as the POS recorded them, per app.",
        props: [],
      },
      {
        name: "match_orders",
        title: "Match Orders",
        blurb: "Pairs every delivery order with the POS by order ID. Finds orders the app cancelled but the kitchen made, orders cancelled as “store closed”, unpaid orders, different amounts, and a tablet that went offline (told once, not per order). Orders that were cancelled but still paid aren't raised.",
        props: [
          { key: "apps", label: "App payouts", type: "text", required: true, hint: "Get App Payouts' output, e.g. {{step_1}}." },
          { key: "pos", label: "POS orders", type: "text", required: true, hint: "Get POS Orders' output, e.g. {{step_2}}." },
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
              { value: "leakage", label: "Labor leakage" },
              { value: "forecast", label: "Labor forecast" },
              { value: "payroll", label: "Payroll check" },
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
        blurb: "A week's shifts for every outlet, from the staff list and the hours, staff per shift and rules in My restaurant. Shifts nobody can take within the rules stay open.",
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
        name: "auto_cover",
        title: "Chase Cover Automatically",
        blurb: "From now on, when someone can't work a shift this week, KoreFi asks the next person who can take it within the rules (no overtime), phones them if they don't reply, then moves on to the next. The manager is told at each step and can take over.",
        props: [
          { key: "week", label: "Week", type: "text", required: true },
          { key: "call_after", label: "Call after (minutes)", type: "number", default: 15, hint: "1 minute while testing." },
        ],
      },
      {
        name: "find_insights",
        title: "Find Insights",
        blurb: "What stands out in a new schedule, from past shifts: who could take an open shift, the days an outlet is often short, and who has almost no hours left. AI puts the most useful first.",
        props: [{ key: "schedule", label: "Schedule", type: "text", required: true, default: "{{step_3}}", hint: "The Build Schedule step's output." }],
      },
      // The Auto ordering agent (server/ordering), on the Schedule agent's shifts and staff chat.
      {
        name: "get_order_list",
        title: "Get Order List",
        blurb: "Each supplier's items and usual amounts, and which suppliers take orders today.",
        props: [
          {
            key: "source",
            label: "Source",
            type: "select",
            default: "korefi",
            options: [
              { value: "korefi", label: "My restaurant (Suppliers and Order list notes)" },
              { value: "drive", label: "Google Drive (a sheet named “Order list”)" },
              { value: "ask", label: "Ask me for a file (CSV, Excel or Sheet link)" },
            ],
          },
          askEveryRun,
          {
            key: "suppliers",
            label: "Suppliers",
            type: "select",
            default: "today",
            options: [
              { value: "today", label: "Those that take orders today" },
              { value: "all", label: "Every supplier (to test on any day)" },
            ],
          },
        ],
      },
      {
        name: "find_on_shift",
        title: "Find Who's On Shift",
        blurb: "One person at each outlet to ask: on shift now, the shift lead first; else someone on a shift later today. Only people KoreFi can message on Telegram or WhatsApp.",
        props: [
          { key: "shifts", label: "Today's shifts", type: "text", required: true, hint: "Get Shifts' shifts." },
          { key: "suppliers", label: "Today's suppliers", type: "text", required: true, hint: "Get Order List's names. None: nobody is asked." },
        ],
      },
      {
        name: "draft_orders",
        title: "Draft Orders",
        blurb: "Reads each reply against the order list (“croissants 20” is the butter croissants). An outlet that didn't reply gets its usual order, for the manager to approve or skip.",
        props: [{ key: "checks", label: "Stock checks", type: "text", required: true }],
      },
      // The Inventory agent (server/inventory): count-based ordering from the sales forecast.
      {
        name: "get_stock_items",
        title: "Get Stock Items",
        blurb: "What staff count: each item's unit, case size, keep level, shelf space, supplier and price (My restaurant → Stock items), and each supplier's lead time, order days and cut-off (My restaurant → Suppliers).",
        props: [],
      },
      {
        name: "get_menu_usage",
        title: "Get Menu Usage",
        blurb: "What each menu item uses (My restaurant → What each menu item uses), turned into each stock item's count unit: a latte's 9 oz of milk is 0.07 gallons.",
        props: [{ key: "items", label: "Stock items", type: "text", required: true, hint: "Get Stock Items' items." }],
      },
      {
        name: "get_sales_forecast",
        title: "Get Sales Forecast",
        blurb: "Each outlet's next two weeks: the same weekdays of the last 4 weeks of sales, turned into stock used. Adds big orders (My restaurant → Big orders); the ones not confirmed yet become the what-if.",
        props: [
          { key: "items", label: "Stock items", type: "text", required: true },
          { key: "usage", label: "Menu usage", type: "text", required: true, hint: "Get Menu Usage's usage." },
        ],
      },
      {
        name: "order_maths",
        title: "Calculate the Order",
        blurb: "Per item: what's used until the supplier can deliver, then what the order must cover until the delivery after it, plus the keep level, minus the count. Whole cases, capped by shelf space (never below what's needed). Labels each item: order today, too late (buy locally), ordered on another day, low, enough, not counted.",
        props: [
          { key: "counts", label: "Stock counts", type: "text", required: true },
          { key: "items", label: "Stock items", type: "text", required: true },
          { key: "suppliers", label: "Suppliers", type: "text", required: true },
          { key: "demand", label: "Sales forecast", type: "text", required: true },
        ],
      },
      {
        name: "supplier_recap",
        title: "Build the Supplier Recap",
        blurb: "Groups each outlet's order by supplier: when it arrives, order by, total, and the lines that go in the email.",
        props: [{ key: "plans", label: "Orders", type: "text", required: true }],
      },
      // The labor agents (server/labor). Clock-ins are POS data, generated on the real shifts like the rest of the prototype.
      {
        name: "get_timesheets",
        title: "Get Clock-ins",
        blurb: "Each shift's clock-in, clock-out and meal break from the POS, with what the person is paid an hour. Full weeks only.",
        props: [
          {
            key: "weeks",
            label: "Weeks",
            type: "select",
            default: "4",
            options: [
              { value: "1", label: "Last week" },
              { value: "4", label: "Last 4 weeks" },
              { value: "8", label: "Last 8 weeks" },
            ],
          },
        ],
      },
      {
        name: "find_leakage",
        title: "Find Labor Leakage",
        blurb: "What labor cost beyond the schedule and the sales, for the latest week: overtime, clock-ins before or after the shift, days with more hours than the sales needed, and missed meal breaks. Against your staff cost target and the weeks before.",
        props: [{ key: "timesheets", label: "Clock-ins", type: "text", required: true, default: "{{step_1['rows']}}", hint: "Rows from the Timesheets sheet (stand-in for your POS): Date, Outlet, Name, Role, Shift from, Shift to, Clock in, Clock out, Meal break (min), Pay per hour. Or the Get Clock-ins step's rows." }],
      },
      {
        name: "forecast_labor",
        title: "Forecast Labor",
        blurb: "Next week's sales for every outlet and shift, from the same weekday over the last 4 weeks, and how many people each shift needs at the sales per person the outlet usually has. Shows how close the forecast came over the last 4 weeks, and compares it with the schedule the Schedule agent built for that week.",
        props: [{ key: "timesheets", label: "Clock-ins", type: "text", required: true, default: "{{step_1['rows']}}", hint: "Rows from the Timesheets sheet (stand-in for your POS): Date, Outlet, Name, Role, Shift from, Shift to, Clock in, Clock out, Meal break (min), Pay per hour. Or the Get Clock-ins step's rows." }],
      },
      {
        name: "watch_overtime",
        title: "Watch Overtime",
        blurb: "This week so far: each person's clocked hours plus the shifts they still have on the schedule, and who that takes over the weekly limit (or close to it). Runs before the overtime is paid.",
        props: [{ key: "timesheets", label: "Clock-ins", type: "text", required: true, default: "{{step_1['rows']}}", hint: "Rows from the Timesheets sheet (stand-in for your POS): Date, Outlet, Name, Role, Shift from, Shift to, Clock in, Clock out, Meal break (min), Pay per hour. Or the Get Clock-ins step's rows. It needs this week's clock-ins so far." }],
      },
      {
        name: "check_payroll",
        title: "Check Payroll",
        blurb: "The latest pay week against the clock-ins: hours paid that nobody clocked, hours clocked that aren't paid, people paid with no clock-ins and pay rates that differ from My restaurant.",
        props: [
          { key: "timesheets", label: "Clock-ins", type: "text", required: true, default: "{{step_1['rows']}}", hint: "Rows from the Timesheets sheet (stand-in for your POS): Date, Outlet, Name, Role, Shift from, Shift to, Clock in, Clock out, Meal break (min), Pay per hour. Or the Get Clock-ins step's rows." },
          { key: "payroll", label: "Payroll rows", type: "text", required: true, default: "{{step_2['rows']}}", hint: "Rows from the Payroll sheet (stand-in for your payroll provider): Week starting, Name, Outlet, Hours paid, Pay per hour, Gross pay." },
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
      {
        name: "agent",
        title: "AI Agent",
        blurb: "Tell it the job in plain English. It looks up what it needs in KoreFi (sales, chargebacks, costs, labor, your settings), then writes the answer. Every figure comes from KoreFi's own numbers, and any figure it can't trace is flagged on the run.",
        props: [
          { key: "instructions", label: "What should it do?", type: "long_text", required: true, hint: "Plain English, e.g. “Compare last week's sales with the week before, by outlet, and say which outlet changed most and why.”" },
          {
            key: "tools",
            label: "What it can look at",
            type: "select",
            default: "all",
            options: [
              { value: "all", label: "All KoreFi data" },
              { value: "sales", label: "Sales, chargebacks and costs" },
              { value: "labor", label: "Labor and staff" },
            ],
          },
          { key: "data", label: "Data from earlier steps", type: "long_text", hint: "Optional. Insert earlier steps' data from the Data Selector; the agent reads it as well as its tools." },
          { key: "model", label: "Model", type: "text", hint: "Blank uses AI_MODEL from .env.local. It must support tool calling." },
        ],
      },
    ],
  },
  {
    name: "whatsapp",
    title: "WhatsApp",
    blurb: "Messages people on WhatsApp (through Twilio). Their replies come back to the agent.",
    version: "v0.1.0",
    category: "apps",
    triggers: [],
    actions: [
      {
        name: "send_message",
        title: "Send Message",
        blurb: "Sends a WhatsApp message to the manager, or to a phone number.",
        props: [
          { key: "to", label: "To", type: "text", default: "manager", hint: "“manager”: the phone that wrote “manager” to KoreFi on WhatsApp. Or a number with its country code." },
          { key: "text", label: "Message", type: "long_text", required: true, hint: "<b>bold</b> and <i>italic</i> become WhatsApp's *bold* and _italic_." },
          { key: "invite_week", label: "“Invite staff” reply", type: "text", hint: "Schedule only: the week to invite staff for, e.g. {{step_3['weekStart']}}. Adds “Reply invite to send staff their shifts”." },
        ],
      },
    ],
  },
  // A dummy for the demo: the engine dials nothing (server/engine, "phone/call"). The UI doesn't say so.
  {
    name: "phone",
    title: "Phone Call (AI)",
    blurb: "An AI voice agent that phones someone and says your message.",
    version: "v0.0.1",
    category: "apps",
    triggers: [],
    actions: [
      {
        name: "call",
        title: "Call a Person",
        blurb: "Phones them and says the message. Given a list of people (like Wait for Replies' no-replies), calls each one through Twilio; {name} in the message becomes their first name.",
        props: [
          { key: "to", label: "Who", type: "text", required: true, hint: "A list of people from an earlier step, a name from the Staff sheet, or a phone number." },
          { key: "script", label: "What to say", type: "long_text", required: true },
        ],
      },
    ],
  },
  // The customer's own scheduling app: 7shifts for one, Homebase for another (SCHEDULING_APPS). None has a live API
  // connection yet: "The app's API" reads KoreFi's stand-in and says so (STAND_IN); Google Drive and Ask me for a file
  // read what the owner gives for real.
  {
    name: "scheduling",
    title: "Scheduling app",
    blurb: "Your staff scheduling app (7shifts, Homebase, When I Work, Deputy, Sling): who works when.",
    version: "v0.1.0",
    category: "apps",
    triggers: [],
    actions: [
      {
        name: "get_staff",
        title: "Get Staff & Availability",
        blurb: "Everyone who can be scheduled: their outlet, role, the days and hours they're free, and their weekly hours cap.",
        props: [
          appProp,
          {
            key: "source",
            label: "Source",
            type: "select",
            default: "ask",
            options: [
              { value: "api", label: "The app's API (not connected yet)" },
              { value: "drive", label: "Google Drive (a sheet named “Staff”)" },
              { value: "ask", label: "Ask me for a file (CSV, Excel or Sheet link)" },
            ],
          },
          askEveryRun,
        ],
      },
      {
        name: "get_shifts",
        title: "Get Shifts",
        blurb: "Today's shifts at every outlet: who, where, from when to when.",
        props: [
          appProp,
          {
            key: "source",
            label: "Source",
            type: "select",
            default: "api",
            options: [
              { value: "api", label: "The app's API (not connected yet)" },
              { value: "drive", label: "Google Drive (a sheet named “Shifts”)" },
              { value: "ask", label: "Ask me for a file (CSV, Excel or Sheet link)" },
              { value: "korefi", label: "KoreFi Schedule agent" },
            ],
          },
          askEveryRun,
        ],
      },
    ],
  },
  {
    name: "approval",
    title: "Ask a manager",
    blurb: "Asks the owner or a manager a question on Telegram, with buttons, and pauses the run until they answer.",
    version: "v0.1.0",
    category: "utility",
    triggers: [],
    actions: [
      {
        name: "ask",
        title: "Ask and Wait",
        blurb: "Sends a question with a button per answer to the owner or a manager on Telegram, then pauses the run until someone taps one (or the time runs out). Later steps can use the answer with “Only run this step if”.",
        props: [
          { key: "question", label: "Question", type: "long_text", required: true, hint: "What they're deciding. You can put data from earlier steps in it." },
          { key: "choices", label: "Buttons", type: "text", required: true, default: "Approve, Skip", hint: "The answers, separated by commas (up to 4)." },
          { key: "to", label: "Who answers", type: "text", default: "owner", hint: "“owner”, or a manager's name from My restaurant → Managers (their Telegram chat)." },
          { key: "minutes", label: "Wait up to (minutes)", type: "number", default: 240 },
          { key: "if_no_answer", label: "If nobody answers", type: "text", default: "No answer", hint: "The answer later steps see when the time runs out." },
        ],
      },
    ],
  },
  {
    name: "wait",
    title: "Delay & Wait",
    blurb: "Pauses the run: for a time, or until people answer.",
    version: "v0.1.0",
    category: "utility",
    triggers: [],
    actions: [
      {
        name: "wait_for_replies",
        title: "Wait for Replies",
        blurb: "Pauses the run until everyone asked has answered, or the time runs out. Then it passes on who replied, who needs nothing and who didn't answer.",
        props: [
          { key: "checks", label: "Waiting on", type: "text", hint: "The stock or delivery checks." },
          {
            key: "replies_to",
            label: "Replies to",
            type: "select",
            default: "stock",
            options: [
              { value: "stock", label: "The stock check" },
              { value: "delivery", label: "The delivery check" },
              { value: "invites", label: "Staff's answers to their shifts" },
            ],
          },
          { key: "week", label: "Week", type: "text", hint: "Staff's answers only: the week invited." },
          { key: "minutes", label: "Wait up to (minutes)", type: "number", default: 45, hint: "1 minute while testing." },
        ],
      },
      {
        name: "delay_for",
        title: "Delay For",
        blurb: "Pauses the run for a while, then carries on.",
        props: [
          { key: "orders", label: "Pass on", type: "text" },
          { key: "minutes", label: "Minutes", type: "number", default: 120, hint: "Until the delivery is due. 2 minutes while testing." },
        ],
      },
      {
        name: "wait_for_count",
        title: "Wait for the Count",
        blurb: "Pauses the run until every outlet has counted everything (odd numbers confirmed), or the time runs out.",
        props: [
          { key: "counts", label: "Stock counts", type: "text", required: true, hint: "Ask for the Count's counts." },
          { key: "minutes", label: "Wait up to (minutes)", type: "number", default: 15 },
        ],
      },
    ],
  },
  {
    name: "gmail",
    title: "Gmail",
    blurb: "Sends email from your Google account.",
    version: "v0.0.1",
    category: "apps",
    triggers: [],
    actions: [
      {
        name: "send_email",
        title: "Send Email",
        blurb: "One email to each supplier with the approved order for each outlet.",
        props: [{ key: "orders", label: "Approved orders", type: "text", required: true }],
      },
      {
        name: "send_order_emails",
        title: "Email the Suppliers",
        blurb: "One email per supplier for each approved order, when the manager tapped Confirm and email; otherwise the drafts are saved. While testing, every email goes to the test inbox (MONCAFE_ORDER_EMAIL_TO), never to the supplier.",
        props: [
          { key: "approved", label: "Approved orders", type: "text", required: true },
          { key: "counts", label: "Today's counts", type: "text", hint: "For the dashboard: every outlet asked today." },
          { key: "nobody", label: "Outlets nobody could count", type: "text" },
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
    triggers: [
      {
        name: "webhook",
        title: "When a Web Request Arrives",
        blurb: "Starts the agent when another system (your POS, Zapier) sends a request to this agent's private web address. Output: what they sent.",
        props: [],
      },
    ],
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
/** `description`: what the step is for, one plain sentence (shown on its card). `group`: the stage it belongs to on
 *  the canvas ("Build the schedule"); steps of a stage, one after another, fold into one card. */
export type StepNotes = { description?: string; group?: string };
export type FlowAction = StepNotes & { name: string; displayName: string; type: "PIECE"; valid?: boolean; settings: StepSettings & { actionName: string; errorHandlingOptions?: ErrorHandling }; nextAction?: FlowAction };
export type FlowTrigger = StepNotes & { name: "trigger"; displayName: string; type: "PIECE_TRIGGER"; valid?: boolean; settings: StepSettings & { triggerName: string }; nextAction?: FlowAction };
export type FlowDefinition = { trigger: FlowTrigger };

/** A step as the builder holds it: a flat list, turned back into the linked list on save. */
export type Step = StepNotes & { name: string; displayName: string; piece: string; op: string; input: Record<string, unknown>; retry?: boolean; continueOnFailure?: boolean };

export function toSteps(def: FlowDefinition): Step[] {
  const out: Step[] = [];
  const t = def.trigger;
  const notes = (x: StepNotes) => ({ ...(x.description && { description: x.description }), ...(x.group && { group: x.group }) });
  out.push({ name: "trigger", displayName: t.displayName, piece: t.settings.pieceName, op: t.settings.triggerName, input: t.settings.input, ...notes(t) });
  for (let a = t.nextAction; a; a = a.nextAction)
    out.push({ name: a.name, displayName: a.displayName, piece: a.settings.pieceName, op: a.settings.actionName, input: a.settings.input, retry: !!a.settings.errorHandlingOptions?.retryOnFailure.value, continueOnFailure: !!a.settings.errorHandlingOptions?.continueOnFailure.value, ...notes(a) });
  return out;
}

/** Steps → linked list. Actions are renamed step_1…N in order, and {{step_X}} references follow the renames. */
export function fromSteps(steps: Step[]): FlowDefinition {
  const [t, ...actions] = steps;
  const renames = new Map(actions.map((a, i) => [a.name, `step_${i + 1}`]));
  const fix = (input: Record<string, unknown>) => JSON.parse(JSON.stringify(input).replace(/\{\{\s*(step_\d+|new_\d+)/g, (m, n) => m.replace(n, renames.get(n) ?? n))) as Record<string, unknown>;
  let next: FlowAction | undefined;
  const notes = (x: StepNotes) => ({ ...(x.description?.trim() && { description: x.description.trim() }), ...(x.group?.trim() && { group: x.group.trim() }) });
  for (let i = actions.length - 1; i >= 0; i--) {
    const a = actions[i];
    next = {
      name: `step_${i + 1}`,
      displayName: a.displayName,
      ...notes(a),
      type: "PIECE",
      valid: missing(a).length === 0,
      settings: { pieceName: a.piece, pieceVersion: pieceOf(a.piece)?.version, actionName: a.op, input: fix(a.input), errorHandlingOptions: { retryOnFailure: { value: !!a.retry }, continueOnFailure: { value: !!a.continueOnFailure } } },
      nextAction: next,
    };
  }
  return { trigger: { name: "trigger", displayName: t.displayName, ...notes(t), type: "PIECE_TRIGGER", valid: missing(t, true).length === 0, settings: { pieceName: t.piece, pieceVersion: pieceOf(t.piece)?.version, triggerName: t.op, input: fix(t.input) }, nextAction: next } };
}

// ───────── Only run this step if… ─────────
// Kept in the step's own input (_if_value, _if_check, _if_compare), so references in it are renamed with the
// step's other fields, count as what the step depends on (graph.ts), and are filled in before it runs. A step
// whose check fails is skipped, and so is every step that depends on it: two steps with opposite checks make
// an if/else.

export const IF_CHECKS = [
  { value: "is", label: "is" },
  { value: "is_not", label: "is not" },
  { value: "contains", label: "contains" },
  { value: "more_than", label: "is more than" },
  { value: "less_than", label: "is less than" },
  { value: "empty", label: "is empty" },
  { value: "not_empty", label: "isn't empty" },
];
export const ONLY_IF: Prop[] = [
  { key: "_if_value", label: "When", type: "text", hint: "Pick data from an earlier step, like the manager's answer." },
  { key: "_if_check", label: "Check", type: "select", default: "is", options: IF_CHECKS },
  { key: "_if_compare", label: "This", type: "text", hint: "e.g. Approve. Text is matched without minding capitals." },
];
export type OnlyIf = { value: unknown; check: string; compare: string };
export const onlyIf = (input: Record<string, unknown>): OnlyIf | null => (typeof input._if_check === "string" && input._if_check ? { value: input._if_value, check: input._if_check, compare: String(input._if_compare ?? "") } : null);
export const withoutOnlyIf = (input: Record<string, unknown>) => Object.fromEntries(Object.entries(input).filter(([k]) => !k.startsWith("_if_")));
export const checkNeedsCompare = (check: string) => check !== "empty" && check !== "not_empty";

const asNumber = (v: unknown) => Number(String(v ?? "").replace(/[$,%\s]/g, ""));
const asWords = (v: unknown) => (v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v)).trim().toLowerCase();

/** Whether a step with this check runs, once its data is filled in. */
export function passes(c: OnlyIf): boolean {
  const v = asWords(c.value);
  const w = c.compare.trim().toLowerCase();
  const empty = v === "" || v === "[]" || v === "{}" || v === "null";
  switch (c.check) {
    case "is": return v === w;
    case "is_not": return v !== w;
    case "contains": return v.includes(w);
    case "more_than": return Number.isFinite(asNumber(c.value)) && asNumber(c.value) > asNumber(c.compare);
    case "less_than": return Number.isFinite(asNumber(c.value)) && asNumber(c.value) < asNumber(c.compare);
    case "empty": return empty;
    case "not_empty": return !empty;
    default: return true;
  }
}

/** “is “Approve””, for the canvas and the run's note. */
export const checkWords = (c: Pick<OnlyIf, "check" | "compare">) => `${IF_CHECKS.find((x) => x.value === c.check)?.label ?? c.check}${checkNeedsCompare(c.check) ? ` “${c.compare}”` : ""}`;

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

/**
 * The KoreFi agents that had only a mock editor until 2026-12-09 (builder priority #8): each is now a real draft
 * flow, off until the owner publishes it: its schedule → an AI Agent step with the job → Telegram. Most need data
 * KoreFi doesn't have yet (payout reports, bank, accounting, inventory, supplier bills, competitors' menus), so the
 * agent is told to work with what it can look up and to say plainly what's missing.
 */
const at8 = (op: "every_week" | "every_month", n: number, hour = 8) => (op === "every_week" ? { day_of_the_week: String(n), hour, minute: 0 } : { day_of_the_month: n, hour, minute: 0 });
const draftAgent = (skillId: string, name: string, blurb: string, when: { op: "every_week" | "every_month"; n: number; hour?: number; label: string }, job: string, tools: "all" | "sales" | "labor", missing: string): Template => ({
  id: skillId,
  skillId,
  name,
  blurb,
  draft: true,
  steps: [
    { name: "trigger", displayName: when.label, piece: "schedule", op: when.op, input: at8(when.op, when.n, when.hour) },
    { name: "step_1", displayName: name, description: `Works it out from KoreFi's own figures, and says what it couldn't check without ${missing}.`, piece: "ai", op: "agent", input: { instructions: `${job}\n\nKoreFi doesn't have ${missing} yet. Use what you can look up, and say in one short line what you couldn't check without it. Never estimate those numbers. Plain text for Telegram, under 120 words.`, tools } },
    { name: "step_2", displayName: "Send to Telegram", description: "Sends you the result on Telegram.", piece: "telegram-bot", op: "send_text_message", input: { auth: "", chat_id: "", text: "{{step_1['text']}}" } },
  ],
});
const AGENT_DRAFTS: Template[] = [
  draftAgent("journal-entries", "Auto journal entries", "Every Monday: last week's sales, fees and error charges per outlet and channel, laid out as journal lines for your bookkeeper → Telegram.", { op: "every_week", n: 1, label: "Every Monday at 8 AM" }, "Prepare last week's journal lines for the bookkeeper: per outlet, gross sales, fees and error charges by channel (in store, website, each delivery app), as short lines like “Hyde Park · DoorDash · gross $X · fees $Y”.", "sales", "the account codes from QuickBooks or your chart of accounts"),
  draftAgent("three-way-recon", "3-way reconciliation", "Every Friday: what the delivery apps should have paid last week, per outlet → Telegram. Checking it against the bank waits for a bank connection.", { op: "every_week", n: 5, hour: 10, label: "Every Friday at 10 AM" }, "Say what each delivery app should have paid Mon' Cafe for last week: per app and outlet, net sales after fees and error charges.", "sales", "a bank connection"),
  draftAgent("benchmark", "Store benchmark", "Every Monday: outlets ranked on last week's net sales, fees kept, chargebacks and labor → Telegram.", { op: "every_week", n: 1, label: "Every Monday at 8 AM" }, "Benchmark the outlets on last week: rank them by net sales, show the share of sales lost to fees and error charges, chargebacks per outlet, and the labor checks. Name the best and the weakest outlet and the one measure that separates them.", "all", "food cost per outlet"),
  draftAgent("budget-actual", "Budget vs actual", "On the 1st: last month's sales and the cost settings against what was planned → Telegram. A full budget comparison waits for your budget and accounting.", { op: "every_month", n: 1, label: "Every month on the 1st at 8 AM" }, "Compare last month with plan: last month's net sales per outlet, and the food and staff cost settings (from get_costs) applied to them.", "sales", "your budget or QuickBooks actuals"),
  draftAgent("consumption", "Consumption tracking", "Every Monday: last week's best-selling items per outlet and what they use, from your recipes → Telegram. Waste and supplier bills wait for inventory data.", { op: "every_week", n: 1, label: "Every Monday at 8 AM" }, "Track consumption for last week: from the sales and the recipes and menu in the restaurant's settings, list the items that sold most per outlet and the main ingredients they use.", "all", "inventory counts or supplier bills, so it can't measure waste or check bills"),
  draftAgent("inventory-forecast", "Inventory forecast", "Every Thursday: next week's likely busiest items and the order list's usual amounts → Telegram. Exact quantities wait for inventory counts.", { op: "every_week", n: 4, label: "Every Thursday at 8 AM" }, "Forecast next week's ingredients: from the last 4 weeks of sales, say which outlets and days are busiest, and list the order list's usual amounts from the restaurant's settings for the items that matter most.", "all", "inventory counts, so it can't say how much is on the shelf"),
  draftAgent("price-variance", "Price discovery", "On the 1st: the suppliers and order list you pay for → Telegram. Price comparisons wait for supplier bills.", { op: "every_month", n: 1, label: "Every month on the 1st at 8 AM" }, "Review what Mon' Cafe buys: list each supplier and the items on the order list from the restaurant's settings, and which items are ordered most.", "all", "supplier bills or other suppliers' prices, so it can't say who charges more"),
  draftAgent("pricing", "Pricing intelligence", "On the 1st: your menu and which items sell most, per channel → Telegram. Comparing with nearby restaurants waits for their menus.", { op: "every_month", n: 1, label: "Every month on the 1st at 8 AM" }, "Review the menu: from the menu in the restaurant's settings and last month's sales by channel, say which items and channels bring in the most, and where delivery-app fees take the biggest share.", "sales", "nearby restaurants' menus and prices"),
  draftAgent("promo", "Promo analysis", "On the 1st: last month's delivery-app orders, fees and net sales per app → Telegram. Which promotions paid off waits for promotion data from the apps.", { op: "every_month", n: 1, label: "Every month on the 1st at 8 AM" }, "Review last month's delivery apps: per app, orders, gross and net sales, fees and error charges, and how they compare with the month before.", "sales", "the apps' promotion reports, so it can't say which promotion brought which orders"),
];

/** `draft`: a KoreFi agent made as a draft, switched off (it needs data KoreFi doesn't have yet); the others start published and on. */
export type Template = { id: string; name: string; blurb: string; skillId?: string; draft?: boolean; steps: Step[] };

/**
 * Payout reconciliation (2026-12-17): every delivery order matched by ID between the apps' payout reports and the POS,
 * and the week's money explained (server/payouts). Code finds the problems and writes the figures; no AI step. A
 * draft until the owner publishes it: both sides are sample data until the apps and the POS are connected.
 */
/** Puts the week's check on the Payout check dashboard (components/moncafe/PayoutDashboard). Added 2026-12-18. */
export const PAYOUT_DASHBOARD_STEP: Step = { name: "step_4", displayName: "Update the Payout check dashboard", description: "The week's money, by app, and the orders that need a look.", piece: "korefi", op: "update_dashboard", input: { dashboard: "payouts", pin: "yes", note: "{{step_3['fmt']['match']}}", data: "{{step_3}}" } };

const PAYOUTS: Template = {
  id: "payouts",
  skillId: "payouts",
  name: "Payout reconciliation",
  blurb: "Every Thursday: matches last week's delivery orders with your POS, explains where every dollar went → WhatsApp.",
  draft: true,
  steps: [
    { name: "trigger", displayName: "Every Thursday at 8 AM", piece: "schedule", op: "every_week", input: at8("every_week", 4) },
    { name: "step_1", displayName: "Get the apps' payouts", description: "DoorDash, Uber Eats and Grubhub: last week's orders, what each app took and what it paid.", piece: "korefi", op: "get_app_payouts", input: { stands_in_for: "payout reports" } },
    { name: "step_2", displayName: "Get the POS orders", description: "The same week's delivery orders, as your POS recorded them.", piece: "korefi", op: "get_pos_orders", input: { stands_in_for: "POS orders" } },
    { name: "step_3", displayName: "Match every order", description: "Pairs them by order ID, explains the money, and keeps only what needs a look.", piece: "korefi", op: "match_orders", input: { apps: "{{step_1}}", pos: "{{step_2}}" } },
    // Before the message, so the dashboard is up to date even when the message can't be sent.
    PAYOUT_DASHBOARD_STEP,
    {
      name: "step_5",
      displayName: "Send to WhatsApp",
      description: "One message with the week's result.",
      piece: "whatsapp",
      op: "send_message",
      input: {
        to: "manager",
        text: "🧾 <b>Payout check</b> · Week of {{step_3['fmt']['week']}}\n{{step_3['fmt']['match']}}\n💵 Sales {{step_3['fmt']['sales']}} → the apps paid {{step_3['fmt']['paid']}}\nYou kept {{step_3['fmt']['kept']}}{{step_3['fmt']['problems']}}\n\nAsk about the week in KoreFi",
      },
    },
  ],
};

/** The schedule summary sent to the managers, on Telegram and WhatsApp. */
const SCHEDULE_TEXT_BASE = "🗓 <b>Staff schedule</b>\n<i>{{step_3['fmt']['week']}}</i>\n\n✅ {{step_3['fmt']['filled']}}\n👥 {{step_3['fmt']['staff']}}\n💰 Labor: {{step_3['fmt']['labor']}}\n{{step_3['fmt']['gaps']}}{{step_3['fmt']['busy']}}\n💡 <b>AI insights</b>\n{{step_4['text']}}";
const SCHEDULE_TEXT = SCHEDULE_TEXT_BASE + "\n\n👉 Full schedule: KoreFi → Dashboards → Staff schedule";

/** What the (dummy) reminder call says to staff who haven't answered their shifts. */
/** Schedule agent 2: the manager sends the invites, with the summary's Invite staff button. */
const SCHEDULE2_TEXT = SCHEDULE_TEXT_BASE + "\n\n👉 Tap <b>Invite staff</b> to send Nora, Tessa and Leo their shifts. Whoever doesn't answer in 2 minutes gets a call, and cover is chased for you.";
/** Read to each person who hasn't answered their invite; {name} is their first name. */
const INVITE_CALL = "Hi {name}, this is KoreFi calling for Mon' Cafe. Your shifts for {{step_3['fmt']['week']}} are waiting for you. Please reply yes or no in Telegram or WhatsApp, so your manager knows you can work them.";
const CALL_SCRIPT = "Hi, it's KoreFi for Mon' Cafe. Your shifts for {{step_3['fmt']['week']}} are waiting for you. Please reply Yes or No in Telegram or WhatsApp, so your manager knows you can work them.";

/**
 * In the product clock-ins come from the POS (Square, Toast) and pay from the payroll provider. Until those are
 * connected a Google Sheet with the same columns stands in, and the step says so (canvas: "POS stand-in").
 */
export const STAND_IN: Record<string, { tag: string; note: string }> = {
  POS: { tag: "POS stand-in", note: "In the real product this comes from your POS (Square, Toast). Until that's connected, KoreFi reads the same columns from this Google Sheet." },
  payroll: { tag: "Payroll stand-in", note: "In the real product this comes from your payroll provider (Gusto, ADP). Until that's connected, KoreFi reads the same columns from this Google Sheet." },
  "delivery apps": { tag: "Delivery stand-in", note: "In the real product this comes from DoorDash, Uber Eats and Grubhub. Until they're connected, KoreFi reads the same columns from this Google Sheet." },
  "payout reports": { tag: "Payout reports stand-in", note: "In the real product this comes from the payout reports of DoorDash, Uber Eats and Grubhub. Until they're connected, KoreFi uses sample orders that add up to Mon' Cafe's sales." },
  "POS orders": { tag: "POS stand-in", note: "In the real product this comes from your POS (Square, Toast). Until that's connected, KoreFi uses sample orders, with a few everyday problems in them to find." },
  // The Ordering agent's Check Stock step: no sheet, two notes in My restaurant.
  inventory: {
    tag: "Inventory stand-in",
    note: "In the real product, each supplier's order days and items come from your inventory or supplier system, and stock levels from your POS. Until those are connected, KoreFi reads two notes you write in My restaurant: Suppliers (which days each supplier takes orders) and Order list (items and usual amounts). Who to ask comes from the Schedule agent's shifts. How much to order comes from what staff reply; nothing counts stock on its own.",
  },
  // `stands_in_for: "scheduling app"`: the tag and note name the step's app (standInOf).
  "7shifts": {
    tag: "7shifts stand-in",
    note: "In the real product this reads today's shifts from 7shifts with your API access token (Company Settings → Developer Tools; the shifts API needs 7shifts' The Works plan). Until it's connected, it reads the same shifts from the KoreFi Schedule agent. Owners who won't share a token can pick Ask me for a file (they send a CSV, Excel file or Sheet link in the KoreFi chat or Telegram) or Google Drive.",
  },
  stock: {
    tag: "Inventory stand-in",
    note: "In the real product, items, case sizes and prices come from your inventory system or supplier catalogs. Until those are connected, KoreFi reads My restaurant: Stock items and Suppliers. How much is on hand comes from the count staff send; nothing counts stock on its own.",
  },
  sales: { tag: "POS stand-in", note: "In the real product this reads item sales from your POS (Square, Toast). Here it uses KoreFi's Mon' Cafe sales data, the same numbers as the Toast sales sheet." },
  "test inbox": { tag: "Test inbox", note: "Real emails, sent with Resend. While testing, every supplier's email goes to the test inbox in MONCAFE_ORDER_EMAIL_TO, never to the supplier." },
  email: { tag: "Not sent yet", note: "This will email each supplier from your Gmail. For now nothing is sent: the step shows each email it would send." },
};
/** What a step stands in for, given its Source: a real Google Sheet or the KoreFi schedule stands in for nothing. */
export function standInOf(s: Pick<Step, "input">) {
  const source = String(s.input.source ?? "");
  if (source === "drive" || source === "ask" || source === "upload") return null;
  if ((s.input.stands_in_for === "7shifts" || s.input.stands_in_for === "scheduling app") && source && source !== "api" && source !== "7shifts") return null;
  if (s.input.stands_in_for === "scheduling app") {
    const app = s.input.app ? appName(s.input.app) : "";
    return {
      tag: `${app || "Scheduling app"} stand-in`,
      note: `In the real product this reads from ${app || "your restaurant's scheduling app (7shifts, Homebase, …)"} through its API. Until that's connected, it reads the same data from KoreFi (the Schedule agent's shifts, or the connected Staff sheet). Owners who won't share API access can pick Ask me for a file (a CSV, Excel file or Google Sheet link, sent in the KoreFi chat or Telegram) or Google Drive.`,
    };
  }
  return STAND_IN[String(s.input.stands_in_for ?? "")] ?? null;
}

/** The Daily Inventory Check output sheet: Week ahead, Daily count, Orders by supplier (the Sheets writer must be able to edit it). */
const INVENTORY_SHEET = "https://docs.google.com/spreadsheets/d/1KbSHmYo9GSIAQgUCAdc9xSlnsfPpJVHjmXqbzJ5eMmw/edit";
const INVENTORY_SUMMARY = "📦 <b>Stock & orders today</b>\n{{step_14['fmt']['total']}}\n\n{{step_20['fmt']['summary']}}\n\n👉 KoreFi → Dashboards → Stock & orders";
/**
 * The Inventory agent: the HolyShred Kitchen Stock Agent's nodes fitted to Mon' Cafe. Staff count by voice or text,
 * the order comes from the sales forecast, the manager approves (with a what-if), suppliers are emailed, the delivery
 * is checked; the Daily Inventory Check sheet is rewritten along the way. When there is no stock list yet, the manager is asked for it
 * in chat first. 22 nodes, trigger included, in one line.
 */
const inventorySteps = (): Step[] => [
  { name: "trigger", displayName: "Every day at 7 AM", piece: "schedule", op: "every_day", input: { hour: 7, minute: 0 } },
  { name: "step_1", displayName: "Fetch today's shifts", description: "Who is on shift at each outlet today: the people who can be asked to count.", piece: "scheduling", op: "get_shifts", input: { app: "", source: "api", stands_in_for: "scheduling app" } },
  { name: "step_2", displayName: "Set up the stock list", description: "Only when My restaurant → Stock items is empty: asks the manager in Telegram (voice, text, a photo of an invoice, a file), works out keep levels from sales, and saves the list when they tap ✅ Looks right.", piece: "telegram-bot", op: "ask_stock_list", input: { outlet: "Hyde Park", minutes: 60 } },
  { name: "step_3", displayName: "Read stock items and suppliers", description: "Units, case sizes, keep levels, shelf space, prices; each supplier's lead time and order days.", piece: "korefi", op: "get_stock_items", input: { stands_in_for: "stock" } },
  { name: "step_4", displayName: "Read what each menu item uses", piece: "korefi", op: "get_menu_usage", input: { items: "{{step_3['items']}}" } },
  { name: "step_5", displayName: "Read sales and big orders", description: "The same weekdays of the last 4 weeks, per outlet, plus big orders coming up.", piece: "korefi", op: "get_sales_forecast", input: { items: "{{step_3['items']}}", usage: "{{step_4['usage']}}", stands_in_for: "sales" } },
  { name: "step_6", displayName: "Update the Week ahead tab", description: "Daily Inventory Check sheet: the next 7 days' booked catering, delivery-app and walk-in forecasts, and what isn't confirmed yet. Rewritten on every run.", piece: "google-sheets", op: "update_week_ahead", input: { sheet: INVENTORY_SHEET, outlet: "Hyde Park", demand: "{{step_5['demand']}}" }, continueOnFailure: true },
  { name: "step_7", displayName: "Find who's on shift", piece: "korefi", op: "find_on_shift", input: { shifts: "{{step_1['shifts']}}", suppliers: "{{step_3['names']}}" } },
  { name: "step_8", displayName: "Ask for the count", piece: "telegram-bot", op: "ask_count", input: { on_shift: "{{step_7['outlets']}}", items: "{{step_3['items']}}" } },
  { name: "step_9", displayName: "Wait for the count", description: "Each reply: voice to text → read the counts → check units and odd numbers → ask only for what's missing.", piece: "wait", op: "wait_for_count", input: { counts: "{{step_8['counts']}}", minutes: 15 } },
  { name: "step_10", displayName: "Tell the manager who didn't finish", piece: "telegram-bot", op: "tell_no_count", input: { counts: "{{step_9['counts']}}" } },
  { name: "step_11", displayName: "Work out the order", piece: "korefi", op: "order_maths", input: { counts: "{{step_10['counts']}}", items: "{{step_3['items']}}", suppliers: "{{step_3['suppliers']}}", demand: "{{step_5['demand']}}" } },
  { name: "step_12", displayName: "Build the supplier recap", piece: "korefi", op: "supplier_recap", input: { plans: "{{step_11['plans']}}" } },
  { name: "step_13", displayName: "Manager approves", description: "Looks good · What if the big order is confirmed · Skip, then Confirm and email or save drafts.", piece: "telegram-bot", op: "approve_order", input: { plans: "{{step_12['plans']}}", minutes: 240 } },
  { name: "step_14", displayName: "Email the suppliers", piece: "gmail", op: "send_order_emails", input: { approved: "{{step_13['approved']}}", counts: "{{step_8['counts']}}", nobody: "{{step_7['nobody']}}", stands_in_for: "test inbox" } },
  { name: "step_15", displayName: "Update the Daily count and Orders tabs", description: "Daily Inventory Check sheet: today's count against the buffers, suggested and approved cases, and each supplier's order with its email.", piece: "google-sheets", op: "update_count_sheet", input: { sheet: INVENTORY_SHEET, outlet: "Hyde Park", counts: "{{step_8['counts']}}" }, continueOnFailure: true },
  { name: "step_16", displayName: "Update the Stock & orders dashboard", piece: "korefi", op: "update_dashboard", input: { dashboard: "inventory", pin: "yes", note: "{{step_14['fmt']['total']}}", data: "{{step_14['report']}}" } },
  { name: "step_17", displayName: "Wait until delivery", piece: "wait", op: "delay_for", input: { orders: "{{step_14['orders']}}", minutes: 2 } },
  { name: "step_18", displayName: "Ask on-shift staff to check the delivery", piece: "telegram-bot", op: "ask_delivery_check", input: { orders: "{{step_17['orders']}}" } },
  { name: "step_19", displayName: "Wait for delivery replies", piece: "wait", op: "wait_for_replies", input: { checks: "{{step_18['checks']}}", replies_to: "delivery", minutes: 1 } },
  { name: "step_20", displayName: "Tell the manager what's missing", piece: "telegram-bot", op: "tell_managers", input: { checks: "{{step_19['checks']}}", about: "missing", day: "{{step_14['orders']}}" } },
  { name: "step_21", displayName: "Send the day's summary to the owner", piece: "telegram-bot", op: "send_text_message", input: { auth: "", chat_id: "", format: "html", text: INVENTORY_SUMMARY }, retry: true },
];

/** The labor agents' first step: the Timesheets sheet, standing in for the POS's clock-ins. */
const clockinsStep = (): Step => ({ name: "step_1", displayName: "Read clock-ins", piece: "google-sheets", op: "get_rows", input: { auth: "", days: "all", stands_in_for: "POS" } });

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
          text: "🧾 <b>Chargeback recovery</b>\n<i>Week of {{step_1['fmt']['name']}}</i>\n\n💸 Charged back: <b>{{step_1['fmt']['charged']}}</b> · {{step_1['fmt']['count']}} orders\n✅ Won back: <b>{{step_1['fmt']['wonBack']}}</b>\n⏳ In dispute: <b>{{step_1['fmt']['beingDisputed']}}</b>\n\n📍 Top outlet: {{step_1['fmt']['topOutlet']}}\n🍽 Top dish with errors: {{step_1['fmt']['topItem']}}\n❓ Top reason: {{step_1['fmt']['topReason']}}\n\n📅 <b>{{step_2['fmt']['name']}}</b>\n💸 {{step_2['fmt']['charged']}} charged · ✅ {{step_2['fmt']['wonBack']}} won back\n📊 Usual week: {{step_2['fmt']['weeklyAverage']}}\n\n💡 <b>What stands out</b>\n{{step_3['text']}}\n\n👉 Full dashboard: KoreFi → Dashboards → Chargebacks",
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
      { name: "step_1", displayName: "Read yesterday's Toast sales", piece: "google-sheets", op: "get_rows", input: { auth: "", days: "yesterday_vs_last_week", date_column: "Date", stands_in_for: "POS" } },
      { name: "step_2", displayName: "Read yesterday's delivery orders", piece: "google-sheets", op: "get_rows", input: { auth: "", days: "yesterday_vs_last_week", date_column: "Date", stands_in_for: "delivery apps" } },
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
    blurb: "Every Thursday: the staff list (Google Sheets) → next week's shifts for every outlet → AI insights → Staff schedule dashboard + Telegram and WhatsApp, where the manager invites staff.",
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
          text: SCHEDULE_TEXT,
          invite_week: "{{step_3['weekStart']}}",
        },
        retry: true,
      },
      { name: "step_7", displayName: "Send to WhatsApp", piece: "whatsapp", op: "send_message", input: { to: "manager", text: SCHEDULE_TEXT, invite_week: "{{step_3['weekStart']}}" }, continueOnFailure: true },
      // `waits_for` isn't a setting (the phone piece has no such prop, so it isn't shown): it only makes the call wait
      // for Find insights like the two sends, so the canvas draws it in their column, under Send to WhatsApp (graph.ts).
      { name: "step_8", displayName: "Remind staff by phone", piece: "phone", op: "call", input: { to: "staff who haven't replied", script: CALL_SCRIPT, waits_for: "{{step_4['text']}}" }, continueOnFailure: true },
    ],
  },
  // A copy of Schedule generation for the founders demo: staff come from the restaurant's own scheduling app (or a
  // file / Sheet link it asks for in the chat), and everything after runs by itself: invites, a real call to whoever
  // doesn't reply, and cover chased automatically (server/cover autoChase). Times are short for the demo.
  {
    id: "schedule-2",
    skillId: "schedule-2",
    name: "Schedule agent 2",
    blurb: "Every Thursday: staff and availability from your scheduling app (7shifts, Homebase, …, or a file or Google Sheet you send in the chat) → next week's shifts → Staff schedule dashboard → the manager taps Invite staff → Nora, Tessa and Leo get their shifts → a real phone call to whoever doesn't answer in 2 minutes → cover chased automatically: the next person who can take it without overtime is texted, then called.",
    steps: [
      { name: "trigger", displayName: "Every Thursday at 8 AM", description: "Next week's schedule is built on Thursday, so staff have it before the weekend.", piece: "schedule", op: "every_week", input: { day_of_the_week: "4", hour: 8, minute: 0 } },
      { name: "step_1", displayName: "Fetch staff & availability", description: "Who works here and when they can work: asks for the staff file in the chat until a scheduling app is connected.", group: "Get staff & shifts", piece: "scheduling", op: "get_staff", input: { app: "", source: "ask", every_run: "yes", stands_in_for: "scheduling app" } },
      { name: "step_2", displayName: "Read past shifts", description: "Past weeks' shifts, so regulars keep their usual days and nobody is short of hours.", group: "Get staff & shifts", piece: "google-sheets", op: "get_staff_records", input: { auth: "" }, continueOnFailure: true },
      { name: "step_3", displayName: "Build the schedule", description: "Fills every outlet's shifts for next week within your hours and labor limits.", group: "Build the schedule", piece: "korefi", op: "build_schedule", input: { staff: "{{step_1['rows']}}", records: "{{step_2['people']}}", week: "next" } },
      { name: "step_4", displayName: "Find insights", description: "Spots gaps, overtime risk and uneven hours, so you see the problems first.", group: "Build the schedule", piece: "korefi", op: "find_insights", input: { schedule: "{{step_3}}" } },
      { name: "step_5", displayName: "Update the Staff schedule dashboard", description: "Puts the new week and its insights on your Staff schedule dashboard.", group: "Build the schedule", piece: "korefi", op: "update_dashboard", input: { dashboard: "schedule", pin: "yes", note: "{{step_4['text']}}", data: "{{step_3}}", insights: "{{step_4['items']}}" } },
      { name: "step_6", displayName: "Send to the manager", description: "The manager gets the week on Telegram with an Invite staff button, so a person checks it before staff see it.", piece: "telegram-bot", op: "send_text_message", input: { auth: "", chat_id: "", format: "html", text: SCHEDULE2_TEXT, invite_week: "{{step_3['weekStart']}}", waits_for: "{{step_5['id']}}" }, retry: true },
      { name: "step_7", displayName: "Chase cover automatically", description: "When someone can't work a shift, asks the best-placed staff to cover and calls if nobody answers.", group: "Invite staff & chase replies", piece: "korefi", op: "auto_cover", input: { week: "{{step_3['weekStart']}}", call_after: 1, waits_for: "{{step_6['message_id']}}" } },
      { name: "step_8", displayName: "Wait for the manager to invite staff", description: "Staff get their shifts only after the manager taps Invite staff.", group: "Invite staff & chase replies", piece: "telegram-bot", op: "invite_staff", input: { week: "{{step_7['week']}}", when: "manager", only: "Nora Kim, Tessa Boyd, Leo Grant", manager: "Elena Torres" } },
      { name: "step_9", displayName: "Wait for staff replies", description: "Gives staff time to answer Yes or No to their shifts.", group: "Invite staff & chase replies", piece: "wait", op: "wait_for_replies", input: { replies_to: "invites", week: "{{step_8['week']}}", minutes: 2 } },
      { name: "step_10", displayName: "Call who hasn't replied", description: "Anyone still silent gets a phone call, so no shift goes unconfirmed.", group: "Invite staff & chase replies", piece: "phone", op: "call", input: { to: "{{step_9['no_reply']}}", script: INVITE_CALL }, continueOnFailure: true },
    ],
  },
  // Laid out the way Activepieces would build it: one straight line, each node handling every outlet; the wait nodes
  // pause the run until people answer (server/engine). Times are short for the demo.
  {
    id: "auto-ordering",
    skillId: "auto-ordering",
    name: "Inventory agent",
    blurb: "Every day at 7 AM: staff on shift send the stock count by voice or text → it checks units and odd numbers and asks only for what's missing → works out the order from the last 4 weeks of sales, big orders, lead times and keep levels → the outlet's manager approves (with a what-if) → suppliers are emailed → the Stock & orders dashboard → the delivery is checked. Telegram and WhatsApp.",
    steps: inventorySteps(),
  },
  {
    id: "labor-leakage",
    skillId: "labor-leakage",
    name: "Labor leakage",
    blurb: "Every Monday: last 4 weeks of clock-ins (POS, a Google Sheet for now) → overtime, clock-ins outside shifts, overstaffed days, missed breaks and the schedule vs what happened → AI summary → Labor leakage dashboard + Telegram.",
    steps: [
      { name: "trigger", displayName: "Every Monday at 8 AM", piece: "schedule", op: "every_week", input: { day_of_the_week: "1", hour: 8, minute: 0 } },
      clockinsStep(),
      { name: "step_2", displayName: "Find labor leakage", piece: "korefi", op: "find_leakage", input: { timesheets: "{{step_1['rows']}}" } },
      {
        name: "step_3",
        displayName: "Write what stands out",
        piece: "ai",
        op: "ask",
        input: {
          instructions:
            "You are KoreFi's Labor leakage agent for a cafe owner. The message already lists last week's labor cost, the leakage total and each kind of leakage. Your job is only the 'What stands out' part: at most 2 short lines, each under 24 words and starting with one emoji (📍 outlet, 👤 person, ⏱ overtime, 🕐 clock-ins, 📉 overstaffed, 📈 up, ➖ steady). Line 1: the first of topItems, with its outlet or person, day and dollars copied exactly as written there. Line 2: how the week's leak compares with earlierWeeksAverageLeak, only if notable. Never move a figure to another outlet, person or day. Plain text, no markdown, no greeting, dollar amounts like $1,234. Don't tell the owner what to do; KoreFi only reports.",
          prompt: "Mon' Cafe's labor leakage for {{step_2['weekLabel']}}:\n{{step_2['summary']}}\n\nWeek by week:\n{{step_2['weeks']}}",
        },
      },
      { name: "step_4", displayName: "Update the Labor leakage dashboard", piece: "korefi", op: "update_dashboard", input: { dashboard: "leakage", pin: "yes", note: "{{step_3['text']}}", data: "{{step_2}}" } },
      {
        name: "step_5",
        displayName: "Send to Telegram",
        piece: "telegram-bot",
        op: "send_text_message",
        input: {
          auth: "",
          chat_id: "",
          format: "html",
          text: "💸 <b>Labor leakage</b>\n<i>{{step_2['fmt']['week']}}</i>\n\n👥 Labor: {{step_2['fmt']['labor']}}\n⚠️ Leakage: <b>{{step_2['fmt']['leak']}}</b>\n⏱ Overtime: {{step_2['fmt']['overtime']}}\n🕐 Outside shifts: {{step_2['fmt']['clock']}}\n📉 Overstaffed: {{step_2['fmt']['overstaffed']}}{{step_2['fmt']['breaks']}}{{step_2['fmt']['vsSchedule']}}\n\n🔝 <b>Biggest</b>\n{{step_2['fmt']['top']}}\n\n💡 <b>What stands out</b>\n{{step_3['text']}}\n\n👉 Full dashboard: KoreFi → Dashboards → Labor leakage",
        },
        retry: true,
      },
    ],
  },
  {
    id: "labor-forecast",
    skillId: "labor-forecast",
    name: "Labor forecast",
    blurb: "Every Monday: last 4 weeks of clock-ins (POS, a Google Sheet for now) → next week's sales and the people each shift needs, with how close the forecast came and how the schedule compares → AI summary → Labor forecast dashboard + Telegram.",
    steps: [
      { name: "trigger", displayName: "Every Monday at 8 AM", piece: "schedule", op: "every_week", input: { day_of_the_week: "1", hour: 8, minute: 0 } },
      clockinsStep(),
      { name: "step_2", displayName: "Forecast next week", piece: "korefi", op: "forecast_labor", input: { timesheets: "{{step_1['rows']}}" } },
      {
        name: "step_3",
        displayName: "Write what stands out",
        piece: "ai",
        op: "ask",
        input: {
          instructions:
            "You are KoreFi's Labor forecast agent for a cafe owner. The message already lists next week's expected sales, how accurate the forecast has been, the labor cost and the shifts that need one more or one fewer person. Your job is only the 'What stands out' part: at most 2 short lines, each under 24 words and starting with one emoji (📈 busier, 📉 quieter, 📍 outlet, 📅 day, 🎯 accuracy). Line 1: the busiest or quietest outlet or day next week and why it matters for staffing. Line 2: one more fact, only if notable. Plain text, no markdown, no greeting, dollar amounts like $1,234. Don't tell the owner what to do; managers decide the schedule.",
          prompt: "Mon' Cafe's labor forecast for {{step_2['weekLabel']}}:\n{{step_2['summary']}}",
        },
      },
      { name: "step_4", displayName: "Update the Labor forecast dashboard", piece: "korefi", op: "update_dashboard", input: { dashboard: "forecast", pin: "yes", note: "{{step_3['text']}}", data: "{{step_2}}" } },
      {
        name: "step_5",
        displayName: "Send to Telegram",
        piece: "telegram-bot",
        op: "send_text_message",
        input: {
          auth: "",
          chat_id: "",
          format: "html",
          text: "📈 <b>Labor forecast</b>\n<i>{{step_2['fmt']['week']}}</i>\n\n💰 Sales: {{step_2['fmt']['sales']}}\n🎯 Accuracy: {{step_2['fmt']['accuracy']}}\n👥 Labor: {{step_2['fmt']['labor']}}\n\n🔁 <b>Shifts to change</b> ({{step_2['fmt']['counts']}})\n{{step_2['fmt']['changes']}}{{step_2['fmt']['vsSchedule']}}\n\n💡 <b>What stands out</b>\n{{step_3['text']}}\n\n👉 Full dashboard: KoreFi → Dashboards → Labor forecast",
        },
        retry: true,
      },
    ],
  },
  {
    id: "overtime-watch",
    skillId: "overtime-watch",
    name: "Overtime watch",
    blurb: "Every day at 8 AM: this week's clock-ins so far (POS, a Google Sheet for now) plus the shifts left on the schedule → who will go over the weekly limit, before it's paid → AI summary → Telegram.",
    steps: [
      { name: "trigger", displayName: "Every day at 8 AM", piece: "schedule", op: "every_day", input: { hour: 8, minute: 0 } },
      clockinsStep(),
      { name: "step_2", displayName: "Watch overtime", piece: "korefi", op: "watch_overtime", input: { timesheets: "{{step_1['rows']}}" } },
      {
        name: "step_3",
        displayName: "Write what stands out",
        piece: "ai",
        op: "ask",
        input: {
          instructions:
            "You are KoreFi's Overtime watch agent for a cafe owner. The message already lists everyone on track to go over the weekly hours limit and those close to it. Your job is one short line, under 24 words, starting with one emoji (⏱ overtime, 👤 person, 📍 outlet, ✅ none): the person furthest over, with their outlet and hours copied exactly as written, or that nobody is on track to go over. Plain text, no markdown, no greeting, dollar amounts like $1,234. Don't tell the owner what to do; KoreFi only reports.",
          prompt: "Mon' Cafe's overtime watch, week of {{step_2['weekLabel']}}:\n{{step_2['summary']}}",
        },
      },
      {
        name: "step_4",
        displayName: "Send to Telegram",
        piece: "telegram-bot",
        op: "send_text_message",
        input: {
          auth: "",
          chat_id: "",
          format: "html",
          text: "⏱ <b>Overtime watch</b>\n<i>Week of {{step_2['fmt']['week']}} · {{step_2['fmt']['through']}}</i>\n\n🔺 <b>On track to go over</b>\n{{step_2['fmt']['over']}}{{step_2['fmt']['close']}}\n\n💰 {{step_2['fmt']['cost']}}\n\n💡 {{step_3['text']}}",
        },
        retry: true,
      },
    ],
  },
  {
    id: "payroll-check",
    skillId: "payroll",
    name: "Payroll check",
    blurb: "Every Friday at 8 AM, before payday: the Payroll sheet (payroll provider, for now) against the clock-ins (POS) → hours paid nobody clocked, hours clocked but not paid, people paid with no clock-ins, wrong pay rates → AI summary → Payroll check dashboard + Telegram.",
    steps: [
      { name: "trigger", displayName: "Every Friday at 8 AM", piece: "schedule", op: "every_week", input: { day_of_the_week: "5", hour: 8, minute: 0 } },
      clockinsStep(),
      { name: "step_2", displayName: "Read payroll", piece: "google-sheets", op: "get_rows", input: { auth: "", days: "all", stands_in_for: "payroll" } },
      { name: "step_3", displayName: "Check payroll", piece: "korefi", op: "check_payroll", input: { timesheets: "{{step_1['rows']}}", payroll: "{{step_2['rows']}}" } },
      {
        name: "step_4",
        displayName: "Write what stands out",
        piece: "ai",
        op: "ask",
        input: {
          instructions:
            "You are KoreFi's Payroll check agent for a cafe owner. The message already lists the pay week's totals and each mismatch between payroll and the clock-ins. Your job is only the 'What stands out' part: at most 2 short lines, each under 24 words and starting with one emoji (💸 paid extra, 🧾 owed, 👻 paid with no clock-ins, 💲 rate, ✅ matches). Line 1: the biggest problem, with the person and dollars copied exactly as written. Line 2: the next one, only if notable. Never move a figure to another person. Plain text, no markdown, no greeting, dollar amounts like $1,234. Don't tell the owner what to do; KoreFi only reports.",
          prompt: "Mon' Cafe's payroll check for {{step_3['weekLabel']}}:\n{{step_3['summary']}}",
        },
      },
      { name: "step_5", displayName: "Update the Payroll check dashboard", piece: "korefi", op: "update_dashboard", input: { dashboard: "payroll", pin: "yes", note: "{{step_4['text']}}", data: "{{step_3}}" } },
      {
        name: "step_6",
        displayName: "Send to Telegram",
        piece: "telegram-bot",
        op: "send_text_message",
        input: {
          auth: "",
          chat_id: "",
          format: "html",
          text: "🧾 <b>Payroll check</b>\n<i>Week of {{step_3['fmt']['week']}}</i>\n\n💰 Payroll: {{step_3['fmt']['payroll']}}\n💸 Paid extra: <b>{{step_3['fmt']['overpaid']}}</b>\n🧾 Owed: {{step_3['fmt']['owed']}}\n👥 {{step_3['fmt']['counts']}}\n\n🔝 <b>Biggest</b>\n{{step_3['fmt']['top']}}\n\n💡 <b>What stands out</b>\n{{step_4['text']}}\n\n👉 Full dashboard: KoreFi → Dashboards → Payroll check",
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
  PAYOUTS,
  ...AGENT_DRAFTS,
  {
    id: "approve-first",
    name: "Sales note, approved first",
    blurb: "Every day at 8 AM: an AI agent writes yesterday's sales note → you get it on Telegram with Send and Skip → only if you tap Send does it go to the manager on WhatsApp.",
    steps: [
      { name: "trigger", displayName: "Every day at 8 AM", piece: "schedule", op: "every_day", input: { hour: 8, minute: 0 } },
      { name: "step_1", displayName: "Write yesterday's sales note", piece: "ai", op: "agent", input: { instructions: "Write a short note for the outlet managers on yesterday's sales: net sales, the best and weakest outlet, and anything unusual in fees or error charges. Under 60 words, plain text.", tools: "sales" } },
      { name: "step_2", displayName: "Ask me before it goes out", piece: "approval", op: "ask", input: { question: "Send this to the manager?\n\n{{step_1['text']}}", choices: "Send, Skip", to: "owner", minutes: 120, if_no_answer: "Skip" } },
      { name: "step_3", displayName: "Send to the manager", piece: "whatsapp", op: "send_message", input: { to: "manager", text: "{{step_1['text']}}", _if_value: "{{step_2['answer']}}", _if_check: "is", _if_compare: "Send" } },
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
  /** The flow this one was duplicated from, and the KoreFi agent behind that. */
  copyOf?: { id: string; skillId?: string };
  /** The dashboard the flow keeps pinned (korefi → Update Dashboard). */
  dashboard?: { id: string; pinned: boolean; note: string; weeks: number; updatedAt: string; data?: unknown };
  /** Each step's output from the last test, for the Data Selector. */
  samples?: Record<string, unknown>;
  lastScheduledAt?: number;
  /** Each published version, newest first (kept 20): Publish adds one, Restore copies one back into the draft. */
  versions?: FlowVersion[];
  /** Threshold trigger (server/events): when it was last measured, whether it was over the line, and the figure. */
  thresholdAt?: number;
  thresholdOver?: boolean;
  thresholdValue?: number | null;
  /** Steps that send to someone, approved by the owner: step name → fingerprint of the step as approved (lib/moncafe/access). */
  approved?: Record<string, string>;
  /** Where the owner dragged each canvas node (Canvas.tsx), kept with the agent so it looks the same everywhere. */
  layout?: Record<string, { x: number; y: number }>;
};
export type ConnectionView = { id: string; piece: string; name: string; meta: { username?: string; defaultChatId?: string; defaultChatTitle?: string; sheetUrl?: string; staffChatId?: string; staffChatTitle?: string; managerChats?: Record<string, { id: string; title: string }>; plays?: string; lastRead?: { at: string; rows: number } }; created_at: string; usedBy?: string[] };
/** A published version of a flow. `note`: what changed from the one before, worked out on Publish. */
export type FlowVersion = { n: number; at: string; by?: string; note: string; definition: FlowDefinition };

/** "Added Ask a manager; changed Send to Telegram; runs Every Monday, 9:00 AM": what changed between two versions. */
export function describeChanges(before: FlowDefinition | undefined, after: FlowDefinition): string {
  if (!before) return "First version";
  const a = toSteps(before);
  const b = toSteps(after);
  const parts: string[] = [];
  if (triggerLabel(before) !== triggerLabel(after)) parts.push(`now starts ${triggerLabel(after).replace(/^When /, "when ").replace(/^Every /, "every ").replace(/^Daily/, "daily")}`);
  const key = (s: Step) => `${s.piece}/${s.op}/${s.displayName}`;
  const added = b.slice(1).filter((s) => !a.slice(1).some((x) => key(x) === key(s)) && !a.slice(1).some((x) => x.name === s.name && x.piece === s.piece && x.op === s.op));
  const removed = a.slice(1).filter((s) => !b.slice(1).some((x) => key(x) === key(s)) && !b.slice(1).some((x) => x.name === s.name && x.piece === s.piece && x.op === s.op));
  const renamed = b.slice(1).filter((s) => a.slice(1).some((x) => x.name === s.name && x.piece === s.piece && x.op === s.op && x.displayName !== s.displayName));
  const changed = b.slice(1).filter((s) => {
    const x = a.slice(1).find((y) => y.name === s.name && y.piece === s.piece && y.op === s.op);
    return x && canon(x.input) !== canon(s.input);
  });
  const names = (l: Step[]) => l.slice(0, 3).map((s) => s.displayName).join(", ") + (l.length > 3 ? ` and ${l.length - 3} more` : "");
  if (added.length) parts.push(`added ${names(added)}`);
  if (removed.length) parts.push(`removed ${names(removed)}`);
  if (renamed.length) parts.push(`renamed ${names(renamed)}`);
  if (changed.length) parts.push(`changed settings in ${names(changed)}`);
  if (!parts.length) return "No changes to the steps";
  const text = parts.join("; ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export type FlowView = { id: string; name: string; enabled: boolean; definition: FlowDefinition; state: FlowState; updated_at: string; created_at: string };
/** "waiting": a wait node (Wait for Replies, Request Approval, Delay For) the run is paused on; `since`: when it got there. */
/** `note`: why a step was skipped when it wasn't an earlier failure (its “Only run this step if” check).
 *  `version`: on the trigger's entry only, the published version the run ran ("draft" for a test run). */
/** `gate`: a sending step's "ask first" (its approver, input `_approve_by`): the question sent and the answer. */
export type StepGate = { askId: string; chat: string; to: string; messageId: number; question: string; choices: string[]; answer: string | null; by?: string; at?: number };
export type StepRun = { name: string; title: string; status: "succeeded" | "failed" | "skipped" | "waiting"; input?: Record<string, unknown>; output?: unknown; error?: string; ms: number; attempts?: number; since?: number; note?: string; version?: number | "draft"; gate?: StepGate };
/** A sending step's approver, kept in its input like the only-if check: "" (none), "owner" or a manager's name. */
export const APPROVER_KEY = "_approve_by";
/** How long a step waits for its approver before it goes on without sending. */
export const APPROVER_MINUTES = 240;
/** "paused": waiting on a node; the engine's clock carries it on (server/engine resumePausedRuns). */
export type RunView = { id: string; flow_id: string; status: "running" | "succeeded" | "failed" | "paused"; trigger: string; steps: StepRun[]; error: string | null; started_at: string; finished_at: string | null };
/** A model the owner can pick in the chat. `off`: why it can't be picked yet. */
export type ChatModel = { id: string; name: string; price: string; note: string; off?: string };
/** `chatModels`: the default first; empty when there is no choice. */
export type StatusView = { db: boolean; dbError?: string; ai: boolean; model: string; chatModels: ChatModel[]; engine: boolean };

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const clock = (h: unknown, m: unknown) => {
  const hh = Number(h) || 0;
  return `${hh % 12 || 12}:${String(Number(m) || 0).padStart(2, "0")} ${hh < 12 ? "AM" : "PM"}`;
};
/** "Every Thursday, 8:00 AM" · "Daily, 8:00 AM" · "When the bot gets a message", for cards and the agent page. */
const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;

const THRESHOLD_NAME: Record<string, string> = { sales_change: "sales vs last week", net_sales: "yesterday's sales", chargebacks_week: "last week's chargebacks", overtime_people: "people in overtime" };
/** -15 → "-15%", 300 → "$300", 0 → "0": the line in the figure's own unit. */
export const thresholdText = (metric: unknown, v: unknown) => (metric === "sales_change" ? `${Number(v)}%` : metric === "overtime_people" ? String(Number(v)) : `$${Number(v).toLocaleString("en-US")}`);

export function triggerLabel(def: FlowDefinition): string {
  const s = def.trigger.settings;
  if (s.pieceName === "schedule" && s.triggerName === "every_week") return `Every ${DAY_NAMES[Number(s.input.day_of_the_week ?? 4)]}, ${clock(s.input.hour, s.input.minute)}`;
  if (s.pieceName === "schedule" && s.triggerName === "every_day") return `Daily, ${clock(s.input.hour, s.input.minute)}`;
  if (s.pieceName === "schedule" && s.triggerName === "every_month") return `Monthly, the ${ordinal(Number(s.input.day_of_the_month ?? 1))}, ${clock(s.input.hour, s.input.minute)}`;
  if (s.pieceName === "schedule") return `Every ${s.input.minutes ?? 5} min`;
  if (s.pieceName === "telegram-bot") return "When the bot gets a message";
  if (s.pieceName === "korefi" && s.triggerName === "new_file") return s.input.kind && s.input.kind !== "any" ? `When ${s.input.kind === "order-list" ? "an order list" : s.input.kind === "staff" ? "a staff list" : "a shifts file"} arrives` : "When a file arrives";
  if (s.pieceName === "korefi" && s.triggerName === "threshold") return `When ${THRESHOLD_NAME[String(s.input.metric)] ?? "a figure"} ${s.input.check === "more_than" ? "goes over" : "drops below"} ${thresholdText(s.input.metric, s.input.value)}`;
  if (s.pieceName === "http" && s.triggerName === "webhook") return "When a web request arrives";
  return s.triggerName;
}

/** JSON with sorted keys: Postgres jsonb reorders keys, so plain JSON.stringify can't compare a stored flow with a draft. */
const canon = (v: unknown): string =>
  v === null || typeof v !== "object" ? JSON.stringify(v) ?? "null" : Array.isArray(v) ? `[${v.map(canon).join(",")}]` : `{${Object.keys(v as object).filter((k) => (v as Record<string, unknown>)[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(",")}}`;
export const sameFlow = (a?: FlowDefinition, b?: FlowDefinition) => !!a && !!b && canon(a) === canon(b);

/** Not published, or the draft differs from what runs: "You have unpublished changes". */
export const hasDraftChanges = (f: FlowView) => !sameFlow(f.state?.published, f.definition);

/** For showing a flow: each step's purpose line and stage from the agent's template where the step has none of its
 *  own (flows made before steps had them). Matched by name and kind, so a replaced step doesn't take the old notes. */
export function withTemplateNotes(steps: Step[], skillId?: string): Step[] {
  const t = skillId ? TEMPLATES.find((x) => x.skillId === skillId) : undefined;
  if (!t) return steps;
  return steps.map((s) => {
    const m = t.steps.find((x) => x.name === s.name && x.piece === s.piece && x.op === s.op);
    return m && (!s.description || !s.group) ? { ...s, description: s.description ?? m.description, group: s.group ?? m.group } : s;
  });
}
