"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { user } from "@/lib/mockData";
import type { Account } from "@/lib/mvp3/accounts";
import { useAccount } from "./AccountSwitcher";
import { FOLDERS, REPORTS, agentOf, answer, teamPinnedThreads, outletSheet, chargebackUpdate, payoutCheck, seedThreads, historyThreads, weeklyPnl, setAccountStores, type AgentReply, type Message, type ReportId, type Thread } from "@/lib/mvp3/agents";
import { blankWorkflow, isSchedule, workflowOf, type Workflow } from "@/lib/mvp3/workflows";
import type { Store } from "@/lib/finance/outlets";
import * as FX from "@/lib/mvp3/masaFixture";
import { setMasaFixture } from "@/lib/mvp3/masaFixture";
import { OUT_OF_SCOPE, checklistIn, docsAfterUpload, docsAsk, docsReply, masaReply, missingFor, outOfScope } from "@/lib/mvp3/flows";
import { findOutletLoose, findOutlets, outletsLabel } from "@/lib/mvp3/outletScope";
import { LABOR_AGENT, filesIn, isLaborAsk, isLaborThread, laborAfterUpload, laborHowTo, laborAddSchedule, laborNeedsData, laborOutletWhy, laborScheduled, laborWhyNotSquare, looksLabor } from "@/lib/mvp3/labor";
import { FLOWS_CHANGED, mc, type AgentFileKind, type CostsView } from "@/lib/moncafe/client";
import { SCHEDULING_APPS, appName } from "@/lib/moncafe/knowledge";
import type { Turn } from "@/lib/moncafe/server/assistant";
import { savedModel } from "@/lib/moncafe/chatModel";
import { isScheduleAsk, parseRunTimeLabel, runTimeAsk, runTimeLabel, SCHEDULE_DASH, scheduleFilter } from "@/lib/moncafe/scheduleAsk";
import { TYPICAL, saveCostSettings, useCostSettings } from "@/lib/finance/costSettings";
import { setTimeShift } from "@/lib/mvp3/timeShift";
import { triggerLabel } from "@/lib/moncafe/pieces";

/** How each chat-agent tool reads in the work log. */
const TOOL_WORK: Record<string, string> = {
  get_sales: "Looked up sales",
  get_chargebacks: "Looked up chargebacks",
  get_payout_check: "Matched last week's delivery orders with your POS",
  get_store_payouts: "Looked up what each store was paid",
  get_pos_sales: "Compared your POS with the delivery apps",
  get_costs: "Read your cost settings",
  check_labor: "Checked labor",
  get_restaurant_info: "Read My restaurant",
  remember_preference: "Saved your preference",
  list_flows: "Read your agents",
  draft_flow: "Built a draft flow",
  change_flow_schedule: "Changed the flow's schedule",
  build_dashboard: "Built the dashboard from your payout reports",
  change_dashboard: "Worked out the change",
};
import { dayRange } from "@/lib/moncafe/storePayouts";
import { isReal, ownDashes } from "@/lib/mvp3/accounts";
import { PAYOUT_BOARD, TEMPLATES, TEMPLATE_IDS, boardChanges, fromTemplate, isBuiltBoard, sameBoard, type BoardSpec, type SavedBoard } from "@/lib/moncafe/boards";
import { DEFAULT_CONFIG, customize, dashStores, shortStore, parseSchedule, scopeSentence, widgetTitle, type Automation, type CardRef, type Dashboard } from "@/lib/mvp3/dashboards";

// MVP 3's state, kept in the layout so chats, edited agents and dashboards survive moving between pages.
//  - Chats: `active` null = a new chat (the home screen).
//  - Agents: the owner's edits to a preset, and agents they wrote from scratch, by id (workflowOf is the preset).
//  - Running an agent opens a chat, plays its steps as a work log, and builds its dashboard (Chargeback recovery).
//  - Dashboards: shaped in that chat, pinned to the sidebar, and put on a schedule (email + dashboard update).
//  - The canvas is the report or dashboard docked right of the chat (the ChatGPT Dots split).
// Prototype: all in memory.

export type CanvasId = ReportId | `dash:${string}` | `outlet:${string}` | `order:${string}`;

/** The first suggestion when the owner points at a card but asks for nothing the agent can do. */
const CARD_ASKS: Record<NonNullable<CardRef["widget"]>, string> = {
  kpis: "Only DoorDash",
  trend: "Last 4 weeks",
  apps: "Only DoorDash and Uber Eats",
  outlets: "Top 10 outlets",
  reasons: "Last 4 weeks",
  recent: "Only Grubhub",
};

/** The page Kori is open beside: `key` finds its last chat again, `label` is the "About:" tag and goes with each question. */
export type KoriPage = { key: string; label: string };

type Ctx = {
  /** Kori's panel, beside any page but the full-page chat. Opening it carries on that page's last chat, or starts one. */
  kori: boolean;
  openKori: (pageKey: string) => void;
  closeKori: () => void;
  about: KoriPage | null;
  setAbout: (p: KoriPage | null) => void;
  threads: Thread[];
  active: Thread | null;
  open: (id: string) => void;
  newChat: () => void;
  send: (text: string) => void;
  /** Files added in the chat (names only, prototype), with any text typed alongside. */
  upload: (files: string[], text?: string) => void;
  /** Home's tiles: ask a question in its own chat. Reopens the chat that already asked it, so repeat clicks don't pile up. */
  ask: (question: string) => void;
  busy: boolean;
  canvas: CanvasId | null;
  /** `outlets`: open a report filtered to the outlets a reply was kept to ("How did Hyde Park do?"). */
  setCanvas: (r: CanvasId | null, outlets?: Store[]) => void;
  /** The outlets the open report starts filtered to, or null for all of the restaurant's. */
  canvasOutlets: Store[] | null;
  /** What the open dashboard switched to after the last reply ("todo", "denied", "unmatched", "uber"), or null. */
  canvasView: string | null;
  /** Opens the chat about Mon' Cafe's staff schedule, dashboard beside it. */
  openScheduleChat: () => void;
  /** A chat asking the owner for the file a paused Mon' Cafe run waits for (Auto ordering's shifts or order list). */
  askForFile: (a: { kind: AgentFileKind; runUrl: string; app?: string }) => void;
  /** The file (or a Google Sheet link) for that ask, sent to the engine; the reply says what it read. */
  sendAgentFile: (f: File | string) => void;
  setCanvasView: (v: string | null) => void;
  expanded: boolean;
  setExpanded: (v: boolean) => void;
  /** The dashboard card the owner pointed at ("Edit in chat"). It rides on their next message, then clears. */
  pointed: CardRef | null;
  setPointed: (r: CardRef | null) => void;
  /** Report sections the owner asked to hide, by report and section title ("hide this" on a pointed card). */
  hiddenCards: Partial<Record<ReportId, string[]>>;
  // agents
  getWorkflow: (id: string) => Workflow | null;
  saveWorkflow: (w: Workflow) => void;
  created: Workflow[];
  newAgent: () => string;
  /** Copy an agent into a new draft ("Copy of …") and return its id; the original is untouched. */
  duplicateAgent: (w: Workflow) => string;
  runAgent: (w: Workflow) => void;
  /** Open a past run's chat (the agent overview's history); a run without one gets a chat holding its reply. */
  openRun: (run: { id: string; thread?: string; week: string; reply: AgentReply }, w: Workflow) => void;
  // dashboards
  dashboards: Dashboard[];
  pinDashboard: (id: string, pinned: boolean) => void;
  /** Open a pinned dashboard as its chat with the dashboard in the canvas. False when it has no chat to open. */
  openDashboard: (id: string) => boolean;
  /** Pin (or unpin) a report the agent opened, e.g. the P&L Summary. Pinned reports are dashboards with `report`. */
  pinReport: (report: ReportId, pinned: boolean) => void;
  setAutomation: (id: string, a: Automation | undefined) => void;
  /** Mon' Cafe's boards (lib/moncafe/boards). `keepBoard` saves the preview, or `spec`, for everyone; both reject if it can't be saved. */
  keepBoard: (id: string, spec?: BoardSpec) => Promise<void>;
  undoPreview: (id: string) => void;
  /** The preview as a dashboard of its own; the one it came from stays as it was. */
  saveAsNewBoard: (id: string) => Promise<string>;
  deleteBoard: (id: string) => Promise<void>;
  /** The saved boards have been read, so one that isn't here is really gone. */
  boardsReady: boolean;
  /** Outlets whose one-page sheet went to their manager ("Send this to Damen's manager"). */
  sheetsSent: Store[];
  markSheetSent: (s: Store) => void;
  /** A restaurant with no reports yet: agents answer "no reports yet", never with another restaurant's figures. */
  sample: boolean;
};

const AgentsContext = createContext<Ctx | null>(null);
/** Null outside the demo's workspace (a customer's /workflows has no KoreFi chat). */
export const useAgentsIfAny = () => useContext(AgentsContext);
export function useAgents() {
  const c = useContext(AgentsContext);
  if (!c) throw new Error("useAgents must be inside <AgentsProvider>");
  return c;
}

let seq = 0;
const id = () => `m${Date.now().toString(36)}${seq++}`;
const STEP_MS = 520;
const now = () => new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

/** The owner's words, shown back when they set a schedule. */
/** A saved or just-built board as a dashboard. */
const boardDashboard = (b: SavedBoard, pinned = false): Dashboard => ({ id: b.id, title: b.spec.title, workflow: "board", agent: "finance", config: DEFAULT_CONFIG, pinned, updated: new Date(b.at).toLocaleDateString("en-US", { month: "short", day: "numeric" }), board: b.spec });

/** A restaurant with no reports yet gets this instead of figures: never another restaurant's numbers. */
function noReportsYet(agent: AgentReply["agent"], restaurant: string): AgentReply {
  return {
    agent,
    title: `No ${restaurant} reports yet`,
    lines: [`I answer from ${restaurant}'s own delivery-app reports, and none have come in yet. Once your apps are connected and KoreFi has verified them, the first reports usually arrive in 2 to 3 days. I'll post here as soon as they do.`],
    work: ["Checked for your reports"],
  };
}

const where = (a: Automation, title: string, report = false) => [a.email && `email the report to ${user.email}`, a.dashboard && (report ? `refresh the pinned ${title}` : `update the ${title} dashboard`)].filter(Boolean).join(" and ");

/** The chats an account opens on: what its agents posted, or none for a restaurant that just joined or has no agent on yet. */
function seedFor(account: Account) {
  setAccountStores(account.stores);
  setTimeShift(account.id === "moncafe");
  setMasaFixture(!!account.teamPinned);
  if (account.stage === "new" || account.agentsOff || account.own) return [];
  if (!account.home) return seedThreads();
  // Masa Kitchen: only the chats behind the dashboards KoreFi pinned, each a summary with suggestions.
  // Leadership flows (2026-11-20): Masa's two weekly agent threads are in Recent chats from the start.
  if (account.teamPinned) return teamPinnedThreads().map((t) => ({ ...t, hidden: false }));
  // Taco Pros' seeded agent chats stay out of Recent chats: they only back the pinned dashboards and agent cards.
  // The Chargebacks chat is where the Chargebacks dashboard was built, so asks there reshape it.
  const seeded = seedThreads().map((t) => ({ ...t, hidden: true, unread: false, ...(t.id === "cb" ? { dashboard: "dash-chargebacks" } : {}) }));
  // Taco Pros also shows a month of past chats in Recent chats (today, yesterday, previous 30 days).
  // Recent chats starts empty (leadership flows, 2026-11-20); the month of past chats is still in Search chats.
  return account.id === "tacopros" ? [...historyThreads().map((t) => ({ ...t, hidden: true })), ...seeded] : seeded;
}

/** Cost settings as comparable text, whatever order their keys were saved in. */
const canonCosts = (c: CostsView) => JSON.stringify({ food: { mode: c.food.mode, value: c.food.value }, staff: { mode: c.staff.mode, value: c.staff.value } });

/** What the owner pinned to the sidebar, per restaurant and per browser. Pins are the owner's call only: a flow
 *  run or a schedule never pins (Dashboards page, 2026-12-08). */
const pinsKey = (account: string) => `kf-mvp3-pins:${account}`;
function readPins(account: string): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(pinsKey(account)) ?? "{}") as Record<string, boolean>;
  } catch {
    return {};
  }
}
function savePin(account: string, id: string, pinned: boolean) {
  try {
    localStorage.setItem(pinsKey(account), JSON.stringify({ ...readPins(account), [id]: pinned }));
  } catch {}
}

/** Taco Pros (Account.home) opens with two dashboards already pinned (Daily P&L is not live, so it isn't pinned), each built in one of its seeded chats. */
function seedDashboards(account: Account): Dashboard[] {
  if (!account.home) return [];
  // A customer's come once its agents have run (the effect below).
  if (account.own) return [];
  const thu = "Every Thursday, 8:00 AM";
  // Masa Kitchen's are pinned by KoreFi, and labelled so.
  const by = account.teamPinned ? { pinnedBy: "team" as const } : {};
  return [
    { ...by, id: "dash-chargebacks", title: "Chargebacks", workflow: "chargebacks", agent: "operations", config: DEFAULT_CONFIG, pinned: false, updated: "Thu 8:00 AM", thread: "cb", automation: { schedule: thu, email: true, dashboard: true } },
    // Mon' Cafe has Payout check instead (below).
    ...(account.id === "moncafe" ? [] : [{ ...by, id: "report-payouts", title: REPORTS.payouts.title, workflow: "payouts", agent: "finance" as const, config: DEFAULT_CONFIG, pinned: false, updated: "Thu 8:00 AM", thread: "payout", report: "payouts" as const, automation: { schedule: thu, email: true, dashboard: true } }]),
    // Mon' Cafe's Daily P&L flow keeps this one (pinned by its first run), drawn from the run's own figures.
    ...(account.id === "moncafe" ? [{ id: "dash-pnl", title: "Daily P&L", workflow: "channel-pnl", agent: "finance" as const, config: DEFAULT_CONFIG, pinned: false, updated: "Daily 8:00 AM", automation: { schedule: "Daily, 8:00 AM", email: false, dashboard: true, telegram: true } }] : []),
    // Its Schedule generation flow keeps this one, with staff replies (components/moncafe/ScheduleDashboard).
    // Its two labor flows keep these (components/moncafe/LaborDashboards), drawn from each run's own figures.
    ...(account.id === "moncafe"
      ? [
          { id: "dash-leakage", title: "Labor leakage", workflow: "labor-leakage", agent: "operations" as const, config: DEFAULT_CONFIG, pinned: false, updated: "Mon 8:00 AM", automation: { schedule: "Every Monday, 8:00 AM", email: false, dashboard: true, telegram: true } },
          { id: "dash-forecast", title: "Labor forecast", workflow: "labor-forecast", agent: "operations" as const, config: DEFAULT_CONFIG, pinned: false, updated: "Mon 8:00 AM", automation: { schedule: "Every Monday, 8:00 AM", email: false, dashboard: true, telegram: true } },
          { id: "dash-payroll", title: "Payroll check", workflow: "payroll", agent: "operations" as const, config: DEFAULT_CONFIG, pinned: false, updated: "Fri 8:00 AM", automation: { schedule: "Every Friday, 8:00 AM", email: false, dashboard: true, telegram: true } },
        ]
      : []),
    // Its Inventory agent keeps this one (components/moncafe/InventoryDashboard): each outlet's count and order.
    ...(account.id === "moncafe" ? [{ id: "dash-inventory", title: "Stock & orders", workflow: "auto-ordering", agent: "operations" as const, config: DEFAULT_CONFIG, pinned: false, updated: "Daily 7:00 AM", automation: { schedule: "Daily, 7:00 AM", email: false, dashboard: true, telegram: true } }] : []),
    // Its Payout reconciliation agent keeps this one (components/moncafe/PayoutDashboard): the week's money and what to check.
    ...(account.id === "moncafe" ? [{ id: PAYOUT_BOARD, board: fromTemplate("payout-check"), title: "Payout check", workflow: "payout-check", agent: "finance" as const, config: DEFAULT_CONFIG, pinned: false, updated: "Thu 8:00 AM", automation: { schedule: thu, email: false, dashboard: true, telegram: true } }] : []),
    ...(account.id === "moncafe" ? [{ id: "dash-schedule", title: "Staff schedule", workflow: "schedule", agent: "operations" as const, config: DEFAULT_CONFIG, pinned: false, updated: "Thu 8:00 AM", automation: { schedule: thu, email: false, dashboard: true, telegram: true } }] : []),
  ];
}

// The open chat and what's beside it, kept for the browser tab, so a refresh on /mvp3 reopens it instead of the
// empty chat (the chat isn't in the URL: ?chat= links belong to Taco Pros). Only chats that are seeded again on
// load come back; a chat started in this session is gone after a refresh, like everything else in memory.
const PLACE = "korefi.mvp3.place";
type Place = { account: string; active: string | null; canvas: CanvasId | null };
function readPlace(account: string): Place | null {
  try {
    const p = JSON.parse(window.sessionStorage.getItem(PLACE) ?? "null") as Place | null;
    return p?.account === account ? p : null;
  } catch {
    return null;
  }
}

/** What a paused run asks the owner for in the chat (Source "Ask me for a file"), in their scheduling app's words. */
function fileAskReply(kind: AgentFileKind, runUrl: string, app?: string): AgentReply {
  const known = !!app && SCHEDULING_APPS.some((a) => a.id === app);
  const name = appName(app);
  const usesApp = known && app !== "none";
  const exportLine = usesApp ? `a ${name} export works` : "an export from any scheduling app works";
  // Not known yet: one question first (which app), then the file.
  if (!known && kind !== "order-list")
    return {
      agent: "operations",
      by: kind === "staff" ? "Schedule agent 2" : "Auto ordering",
      style: "opening",
      title: "Which app do you schedule your staff in?",
      lines: [kind === "staff" ? "I'll get your staff and their availability from it to build next week's schedule." : "I'll get today's shifts from it to check stock with whoever is on."],
      work: [kind === "staff" ? "Paused the Schedule agent 2 run at “Fetch staff & availability”" : "Paused the Auto ordering run at “Fetch today's shifts”"],
      fileAsk: { kind, label: kind === "staff" ? "Staff list" : "Today's shifts", runUrl, askApp: true },
      followUps: [...SCHEDULING_APPS.filter((a) => a.id !== "none").map((a) => `We use ${a.name}`), "None, I'll send a sheet"],
    };
  if (kind === "staff")
    return {
      agent: "operations",
      by: "Schedule agent 2",
      style: "opening",
      title: usesApp ? `Send me your staff list from ${name}.` : "Send me your staff list.",
      lines: [
        `${usesApp ? `${name} isn't connected to KoreFi yet, so drop its export here (CSV or Excel) or paste` : "Drop it here as a CSV or Excel file, or paste"} a Google Sheet link.`,
        "It needs Name, Outlet, Role, Days, From, To and Max hours, plus Phone for the reminder calls. The run is paused until it comes. I asked on Telegram too, so either works.",
      ],
      work: ["Paused the Schedule agent 2 run at “Fetch staff & availability”"],
      fileAsk: { kind, label: "Staff list", runUrl, app },
    };
  if (kind === "shifts")
    return {
      agent: "operations",
      by: "Auto ordering",
      style: "opening",
      title: "To check stock I need today's shifts.",
      lines: [
        `${usesApp ? `${name} isn't connected yet, so drop` : "Drop"} this week's staff schedule here: a CSV or Excel file (${exportLine}), or paste a Google Sheet link.`,
        "It needs the columns Date, Outlet, Name, Start and End. The run is paused until it comes. I asked on Telegram too, so either works.",
      ],
      work: ["Paused the Auto ordering run at “Fetch today's shifts”"],
      fileAsk: { kind, label: "Today's shifts", runUrl, app },
    };
  return {
    agent: "operations",
    by: "Auto ordering",
    style: "opening",
    title: "To check stock I need the order list.",
    lines: ["Drop the order list here, as a CSV or Excel file, or paste a Google Sheet link.", "It needs the columns Supplier, Item and Usual amount. The run is paused until it comes. I asked on Telegram too, so either works."],
    work: ["Paused the Auto ordering run at “Get the order list”"],
    fileAsk: { kind, label: "Order list", runUrl },
  };
}

export function AgentsProvider({ children }: { children: React.ReactNode }) {
  const { account } = useAccount();
  const sample = account.stage === "new";
  const [start] = useState(() => {
    const ts = seedFor(account);
    const p = readPlace(account.id);
    const back = p?.active && ts.some((t) => t.id === p.active) ? p : null;
    return { threads: ts, active: back?.active ?? null, canvas: back?.canvas ?? null };
  });
  const [threads, setThreads] = useState<Thread[]>(start.threads);
  const [activeId, setActiveId] = useState<string | null>(start.active);
  const [canvas, setCanvasState] = useState<CanvasId | null>(start.canvas);
  useEffect(() => {
    try {
      window.sessionStorage.setItem(PLACE, JSON.stringify({ account: account.id, active: activeId, canvas } satisfies Place));
    } catch {
      // Storage blocked: a refresh opens on the empty chat.
    }
  }, [account.id, activeId, canvas]);
  const [canvasOutlets, setCanvasOutlets] = useState<Store[] | null>(null);
  const [canvasView, setCanvasView] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [pointed, setPointed] = useState<CardRef | null>(null);
  const [hiddenCards, setHiddenCards] = useState<Partial<Record<ReportId, string[]>>>({});
  const [sheetsSent, setSheetsSent] = useState<Store[]>([]);
  const markSheetSent = useCallback((s: Store) => setSheetsSent((xs) => (xs.includes(s) ? xs : [...xs, s])), []);
  const [workflows, setWorkflows] = useState<Record<string, Workflow>>({});
  const [dashboards, setDashboards] = useState<Dashboard[]>(() => seedDashboards(account));
  // Switching restaurant (top-bar AccountSwitcher) starts over on that account's chats and dashboards.
  const [seededFor, setSeededFor] = useState(account.id);
  if (seededFor !== account.id) {
    setSeededFor(account.id);
    setThreads(seedFor(account));
    setActiveId(null);
    setCanvasState(null);
    setCanvasOutlets(null);
    setCanvasView(null);
    setExpanded(false);
    setPointed(null);
    setHiddenCards({});
    setSheetsSent([]);
    setDashboards(seedDashboards(account));
    setWorkflows({});
  }
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach(window.clearTimeout), []);

  // The owner's pins come back after a refresh (read after mount: localStorage isn't there on the server).
  useEffect(() => {
    const pins = readPins(account.id);
    setDashboards((ds) => ds.map((d) => (d.id in pins ? { ...d, pinned: pins[d.id] } : d)));
  }, [account.id]);

  // Mon' Cafe: the boards built or changed with Kori, saved for everyone in the restaurant.
  const [boardsFor, setBoardsFor] = useState<string | null>(null);
  useEffect(() => {
    if (account.id !== "moncafe") return;
    let alive = true;
    const pull = () =>
      mc
        .boards()
        .then((saved) => {
          if (!alive) return;
          const pins = readPins(account.id);
          setDashboards((ds) => [
            ...ds.map((d) => {
              const b = saved.find((x) => x.id === d.id);
              return b ? { ...d, board: b.spec, title: b.spec.title } : d;
            }),
            ...saved.filter((b) => isBuiltBoard(b.id) && !ds.some((d) => d.id === b.id)).map((b) => boardDashboard(b, !!pins[b.id])),
          ]);
        })
        .catch(() => {})
        .finally(() => alive && setBoardsFor(account.id));
    void pull();
    window.addEventListener("focus", pull);
    return () => {
      alive = false;
      window.removeEventListener("focus", pull);
    };
  }, [account.id, seededFor]);

  // Mon' Cafe: dashboards kept by its real flows (korefi → Update Dashboard) follow Supabase. Read on load and
  // whenever the tab comes back into focus, so a Thursday run shows up without a refresh.
  useEffect(() => {
    if (!isReal(account) || account.own) return; // A customer's are below.
    let alive = true;
    const pull = () =>
      mc
        .flows()
        .then((flows) => {
          if (!alive) return;
          setDashboards((ds) =>
            ds.map((d) => {
              const keeps = flows.filter((x) => (x.enabled || d.id === "dash-payouts") && x.state?.dashboard?.id === d.id); // Payout check has figures while its agent is still a draft.
              // A duplicate only takes a dashboard over when the original is off.
              const f = keeps.find((x) => x.enabled && !x.state.copyOf) ?? keeps.find((x) => x.enabled) ?? keeps[0];
              const dash = f?.state?.dashboard;
              if (!f || !dash) return d;
              const at = new Date(dash.updatedAt);
              return {
                ...d,
                updated: at.toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" }),
                config: { ...d.config, weeks: dash.weeks || d.config.weeks },
                automation: { schedule: triggerLabel(f.state.published ?? f.definition), email: false, dashboard: true, telegram: true },
                live: { note: dash.note, at: dash.updatedAt, href: f.state.skillId ? `/agent?id=${f.state.skillId}` : `/agent?id=flow:${f.id}`, data: dash.data },
              };
            }),
          );
        })
        .catch(() => {});
    void pull();
    window.addEventListener("focus", pull);
    window.addEventListener(FLOWS_CHANGED, pull);
    return () => {
      alive = false;
      window.removeEventListener("focus", pull);
      window.removeEventListener(FLOWS_CHANGED, pull);
    };
  }, [account.id, seededFor]);

  // A customer: one dashboard for each agent that has run, from their own delivery reports (components/workflows/CustomerDashboard).
  // Read again after a run and when the tab comes back into focus.
  const [ownFor, setOwnFor] = useState<string | null>(null);
  useEffect(() => {
    if (!account.own) return;
    let alive = true;
    const pull = () =>
      Promise.all([mc.storePayouts(), mc.flows()])
        .then(([p, flows]) => {
          if (!alive) return;
          const pins = readPins(account.id);
          setDashboards(
            ownDashes(flows, !!p).map((d) => {
              const f = p ? flows.find((x) => x.state?.skillId === d.workflow) : undefined;
              return {
                id: d.id,
                title: d.title,
                workflow: d.workflow,
                agent: d.id === "dash-alerts" ? ("operations" as const) : ("finance" as const),
                config: DEFAULT_CONFIG,
                pinned: !!pins[d.id],
                updated: p ? `Reports to ${dayRange(p.to, p.to)}` : "No reports yet",
                ...(f?.enabled && { automation: { schedule: triggerLabel(f.state.published ?? f.definition), email: false, dashboard: true } }),
              };
            }),
          );
        })
        .catch(() => {})
        .finally(() => alive && setOwnFor(account.id));
    void pull();
    window.addEventListener("focus", pull);
    window.addEventListener(FLOWS_CHANGED, pull);
    return () => {
      alive = false;
      window.removeEventListener("focus", pull);
      window.removeEventListener(FLOWS_CHANGED, pull);
    };
  }, [account, seededFor]);

  // Mon' Cafe: the P&L page's all-stores food and staff costs are the Daily P&L agent's (api/moncafe/costs), which
  // Telegram also sets ("food 32%"). Pulled on load and on focus; an edit on the page is pushed back.
  const costs = useCostSettings();
  const serverCosts = useRef<string | null>(null);
  useEffect(() => {
    if (account.id !== "moncafe") return;
    let alive = true;
    const pull = () =>
      mc
        .costs()
        .then((c) => {
          if (!alive) return;
          serverCosts.current = canonCosts(c);
          saveCostSettings("all", c);
        })
        .catch(() => {});
    void pull();
    window.addEventListener("focus", pull);
    return () => {
      alive = false;
      window.removeEventListener("focus", pull);
    };
  }, [account.id]);
  useEffect(() => {
    if (account.id !== "moncafe" || serverCosts.current === null) return;
    const local = costs.all ?? TYPICAL;
    if (canonCosts(local) === serverCosts.current) return;
    serverCosts.current = canonCosts(local);
    mc.saveCosts(local).catch(() => {});
  }, [account.id, costs]);

  const setCanvas = useCallback((r: CanvasId | null, outlets?: Store[]) => {
    setCanvasState(r);
    setCanvasOutlets(outlets?.length ? outlets : null);
    setCanvasView(null);
    if (!r) {
      setExpanded(false);
      setPointed(null);
    }
  }, []);

  const open = useCallback(
    (tid: string) => {
      setActiveId(tid);
      setThreads((ts) => ts.map((t) => (t.id === tid ? { ...t, unread: false } : t)));
      setCanvas(null);
    },
    [setCanvas],
  );
  const newChat = useCallback(() => {
    setActiveId(null);
    setCanvas(null);
  }, [setCanvas]);

  const [kori, setKori] = useState(false);
  const [about, setAboutState] = useState<KoriPage | null>(null);
  const aboutRef = useRef<KoriPage | null>(null);
  const setAbout = useCallback((p: KoriPage | null) => {
    aboutRef.current = p;
    setAboutState(p);
  }, []);
  const closeKori = useCallback(() => setKori(false), []);

  const patch = (tid: string, f: (m: Message[]) => Message[]) => setThreads((ts) => ts.map((t) => (t.id === tid ? { ...t, messages: f(t.messages) } : t)));

  /** Post the user's message and a pending reply, fill the work log a step at a time, then swap in the answer. */
  /** `live`: the real reply, once it's ready (`scripted` gives the agent and the steps shown until then). It must not reject. */
  const play = useCallback((tid: string | null, q: string, scripted: AgentReply, extra?: Partial<Thread>, ref?: CardRef, files?: string[], live?: Promise<AgentReply>) => {
    const pid = id();
    const ask: Message = { id: id(), role: "user", text: q, ...(ref && { ref }), ...(files?.length && { files }) };
    const pending: Message = { id: pid, role: "agent", pending: true, agent: scripted.agent, work: scripted.work, done: 0 };
    let target = tid;
    if (!target) {
      target = id();
      const label = q || files?.[0] || "New chat";
      const t: Thread = { id: target, title: label.length > 42 ? label.slice(0, 40) + "…" : label, agent: scripted.agent, at: "Now", unread: false, messages: [ask, pending], ...(aboutRef.current && { page: aboutRef.current.key }), ...extra };
      setThreads((ts) => [t, ...ts]);
      setActiveId(target);
      setCanvasState(null);
    } else {
      const t2 = target;
      setThreads((ts) => ts.map((t) => (t.id === t2 ? { ...t, ...extra, hidden: false, messages: [...t.messages, ask, pending] } : t)));
    }
    const done = target;
    scripted.work.forEach((_, i) => {
      timers.current.push(window.setTimeout(() => patch(done, (m) => m.map((x) => (x.id === pid && "pending" in x ? { ...x, done: i + 1 } : x))), STEP_MS * (i + 1)));
    });
    timers.current.push(
      window.setTimeout(async () => {
        const reply = (await live) ?? scripted;
        patch(done, (m) => m.map((x) => (x.id === pid ? { id: pid, role: "agent", reply, at: now() } : x)));
        const moves = !!(reply.dashboard || reply.outlet || reply.report || reply.canvasId);
        if (moves) setCanvasView(reply.view ?? null);
        if (reply.dashboard) setCanvasState(`dash:${reply.dashboard}`);
        // The chat a board was built in is where it's changed.
        if (reply.board?.kind === "built") {
          const built = reply.board.id;
          setThreads((ts) => ts.map((t) => (t.id === done ? { ...t, dashboard: built } : t)));
          setDashboards((ds) => ds.map((d) => (d.id === built ? { ...d, thread: done } : d)));
        }
        else if (reply.outlet) setCanvasState(`outlet:${reply.outlet}`);
        else if (reply.canvasId) setCanvasState(reply.canvasId as CanvasId);
        else if (reply.report) {
          setCanvasState(reply.report);
          setCanvasOutlets(reply.outlets?.length ? reply.outlets : null);
        }
        if (reply.followOn) {
          const next = reply.followOn;
          timers.current.push(window.setTimeout(() => patch(done, (m) => [...m, { id: id(), role: "agent", reply: next, at: next.at ?? now() }]), 2400));
        }
      }, STEP_MS * (scripted.work.length + 1)),
    );
  }, []);

  // ── Agents ──

  // An account with no agent turned on (Saffron Grill) sees every preset as Not live until it's run.
  const agentsOff = !!account.agentsOff;
  const getWorkflow = useCallback(
    (wid: string) => {
      if (workflows[wid]) return workflows[wid];
      const w = workflowOf(wid);
      return w && agentsOff && w.kind === "preset" ? { ...w, state: "idle" as const } : w;
    },
    [workflows, agentsOff],
  );

  /** A schedule and delivery set on a dashboard carry over to its agent, and the other way round. */
  const saveWorkflow = useCallback((w: Workflow) => {
    setWorkflows((ws) => ({ ...ws, [w.id]: w }));
    const schedule = w.triggers.find(isSchedule);
    setDashboards((ds) => ds.map((d) => (d.workflow === w.id ? { ...d, automation: schedule && (w.deliver.email || w.deliver.dashboard) ? { schedule, ...w.deliver } : undefined } : d)));
  }, []);

  const created = useMemo(() => Object.values(workflows).filter((w) => w.id.startsWith("new-")), [workflows]);

  const newAgent = useCallback(() => {
    const wid = `new-${Date.now().toString(36)}`;
    setWorkflows((ws) => ({ ...ws, [wid]: blankWorkflow(wid) }));
    return wid;
  }, []);

  const duplicateAgent = useCallback((w: Workflow) => {
    const wid = `new-${Date.now().toString(36)}`;
    const copy: Workflow = { ...structuredClone(w), id: wid, title: `Copy of ${w.title}`, kind: "draft", state: "draft", thread: undefined };
    setWorkflows((ws) => ({ ...ws, [wid]: copy }));
    return wid;
  }, []);

  const runAgent = useCallback(
    (w: Workflow) => {
      // An agent missing data the restaurant hasn't shared asks for it, and never says it ran (leadership flows,
      // 2026-11-20). Labor leakage keeps its own ask (lib/mvp3/labor).
      const access = FOLDERS.flatMap((f) => f.skills).find((sk) => sk.id === w.id)?.access ?? w.integrations;
      const needs = !sample && w.id !== "labor-leakage" ? missingFor(access, account) : [];
      if (needs.length) {
        const tid = id();
        const agent = w.agent ?? "operations";
        setThreads((ts) => [{ id: tid, title: w.title, agent, at: "Now", unread: false, messages: [], workflow: w.id }, ...ts]);
        setActiveId(tid);
        setCanvasState(null);
        play(tid, `Run ${w.title}`, docsAsk(w.id, w.title, agent, needs, account));
        return;
      }
      // An agent that isn't live yet goes live on its first run.
      if (w.state === "idle") setWorkflows((ws) => ({ ...ws, [w.id]: { ...(ws[w.id] ?? w), state: "live" } }));
      const steps = w.groups.flatMap((g) => g.steps).filter((s) => s.trim());
      const work = (steps.length ? steps : ["Read last week's data"]).slice(0, 6).map((s) => s.replace(/\.$/, ""));
      const agent = w.agent ?? "operations";
      if (sample) {
        const tid = id();
        setThreads((ts) => [{ id: tid, title: `${w.title} · ${now()}`, agent, at: "Now", unread: false, messages: [], workflow: w.id }, ...ts]);
        setActiveId(tid);
        setCanvasState(null);
        play(tid, `Run ${w.title}`, noReportsYet(agent, account.name));
        return;
      }
      let reply: AgentReply;
      let dashId: string | undefined;
      if (w.id === "chargebacks") {
        dashId = `dash-${w.id}`;
        const existing = dashboards.find((d) => d.id === dashId);
        const d: Dashboard = existing ?? { id: dashId, title: "Chargebacks", workflow: w.id, agent, config: DEFAULT_CONFIG, pinned: false, updated: now() };
        const schedule = w.triggers.find(isSchedule);
        const base = chargebackUpdate();
        const topOutlet = [...FX.FX_OUTLETS].sort((a, b) => b.charged - a.charged)[0]?.store;
        reply = {
          ...base,
          work,
          report: undefined,
          dashboard: dashId,
          lines: [...base.lines, existing ? "I refreshed your Chargebacks dashboard with this run." : "I built a Chargebacks dashboard from this run. Tell me what to change, and pin it to your sidebar if you want to keep it."],
          followUps: ["Only show DoorDash", ...(topOutlet ? [`Only show ${shortStore(topOutlet)}`] : []), "Add why orders get charged back", "Every Thursday at 8 AM, email me this and update the dashboard", "Pin it to my sidebar"],
        };
        const next = { ...d, updated: now(), automation: d.automation ?? (schedule && w.deliver.dashboard ? { schedule, ...w.deliver } : undefined) };
        setDashboards((ds) => (existing ? ds.map((x) => (x.id === dashId ? next : x)) : [...ds, next]));
      } else if (w.id === "payouts") {
        reply = { ...payoutCheck(), work };
      } else if (w.id === "channel-pnl") {
        reply = { ...weeklyPnl(), work };
      } else if (w.id === "labor-leakage") {
        reply = laborNeedsData();
      } else {
        reply = {
          agent,
          title: `${w.title} ran on last week's data`,
          lines: [steps.length ? `I followed its ${steps.length} steps. Nothing needs your attention, and I'll post here when a run finds something.` : "It has no steps yet, so I only read last week's data. Add steps in the editor and run it again."],
          work,
          followUps: ["How did we do last week?"],
        };
      }
      const tid = id();
      // play() needs the thread to exist with its link to the dashboard, so create it here.
      setThreads((ts) => [{ id: tid, title: `${w.title} · ${now()}`, agent, at: "Now", unread: false, messages: [], workflow: w.id, dashboard: dashId }, ...ts]);
      setActiveId(tid);
      setCanvasState(null);
      if (dashId) setDashboards((ds) => ds.map((x) => (x.id === dashId ? { ...x, thread: tid } : x)));
      play(tid, `Run ${w.title}`, reply);
    },
    [dashboards, play, sample, account],
  );

  const runChats = useRef<Record<string, string>>({});
  const openRun = useCallback(
    (run: { id: string; thread?: string; week: string; reply: AgentReply }, w: Workflow) => {
      const known = run.thread ?? runChats.current[run.id];
      if (known && threads.some((t) => t.id === known)) return open(known);
      const tid = id();
      runChats.current[run.id] = tid;
      setThreads((ts) => [{ id: tid, title: `${w.title} · ${run.week}`, agent: run.reply.agent, at: run.week, unread: false, workflow: w.id, messages: [{ id: id(), role: "agent", reply: run.reply, at: run.week }] }, ...ts]);
      setActiveId(tid);
      setCanvas(null);
    },
    [threads, open, setCanvas],
  );

  // ── Dashboards ──

  const pinDashboard = useCallback(
    (did: string, pinned: boolean) => {
      savePin(account.id, did, pinned);
      setDashboards((ds) => ds.map((d) => (d.id === did ? { ...d, pinned } : d)));
    },
    [account.id],
  );

  const openDashboard = useCallback(
    (did: string) => {
      const d = dashboards.find((x) => x.id === did);
      if (!d?.thread || !threads.some((t) => t.id === d.thread)) return false;
      open(d.thread);
      setCanvasState(d.report ?? `dash:${d.id}`);
      return true;
    },
    [dashboards, threads, open],
  );

  /** The agent each report belongs to, and the agent workflow that fills it (if any). */
  const reportDash = useCallback(
    (report: ReportId, thread?: string): Dashboard => ({
      id: `report-${report}`,
      title: REPORTS[report].title,
      workflow: report === "payouts" ? "payouts" : report === "pnl" ? "channel-pnl" : "",
      agent: report === "chargebacks" ? "operations" : "finance",
      config: DEFAULT_CONFIG,
      pinned: false,
      updated: now(),
      thread,
      report,
    }),
    [],
  );

  const pinReport = useCallback(
    (report: ReportId, pinned: boolean) => {
      savePin(account.id, `report-${report}`, pinned);
      setDashboards((ds) => {
        const did = `report-${report}`;
        if (ds.some((d) => d.id === did)) return ds.map((d) => (d.id === did ? { ...d, pinned, thread: d.thread ?? activeId ?? undefined } : d));
        return [...ds, { ...reportDash(report, activeId ?? undefined), pinned }];
      });
    },
    [activeId, reportDash, account.id],
  );

  const setAutomation = useCallback(
    (did: string, a: Automation | undefined) => {
      const d = dashboards.find((x) => x.id === did);
      setDashboards((ds) => {
        const list = ds.some((x) => x.id === did) || !did.startsWith("report-") ? ds : [...ds, reportDash(did.slice(7) as ReportId, activeId ?? undefined)];
        return list.map((x) => (x.id === did ? { ...x, automation: a } : x));
      });
      if (!d) return;
      const w = workflows[d.workflow] ?? workflowOf(d.workflow);
      if (!w) return;
      const triggers = a ? [a.schedule, ...w.triggers.filter((t) => !isSchedule(t))] : w.triggers.filter((t) => !isSchedule(t));
      setWorkflows((ws) => ({ ...ws, [w.id]: { ...w, triggers, deliver: a ? { email: a.email, dashboard: a.dashboard } : w.deliver } }));
    },
    [dashboards, workflows, reportDash, activeId],
  );

  // ── Chat ──

  /** Mon' Cafe's staff schedule: answered from the real one (api/moncafe/schedule/ask). */
  const askSchedule = useCallback(
    (tid: string | null, q: string) => {
      // "Run it every Monday at 9 AM": when the agent runs, not a shift. Offered as a button; nothing moves until it's pressed.
      const current = dashboards.find((d) => d.id === SCHEDULE_DASH)?.automation?.schedule;
      const now = parseRunTimeLabel(current);
      const next = runTimeAsk(q, now);
      if (next) {
        const said = (label: string) => { const [when, at] = label.split(", "); return `${when.replace(/^Every/, "every").replace(/^Daily/, "every day")} at ${at}`; };
        const label = runTimeLabel(next);
        const same = current === label;
        return play(tid, q, {
          agent: "operations",
          style: "plain",
          title: same ? `It already runs ${said(label)}.` : `Run the schedule agent ${said(label)}?`,
          lines: same
            ? []
            : [`${current ? `Right now it runs ${said(current)}. ` : ""}At the new time it builds next week's shifts, refreshes this dashboard and sends the summary to your managers on Telegram and WhatsApp.`],
          work: ["Read the agent's schedule"],
          ...(!same && { scheduleButtons: [{ label: `Change to ${label.replace(/^Every /, "")}`, action: { do: "runTime" as const, time: next } }] }),
        }, { dashboard: SCHEDULE_DASH });
      }
      const said = (threads.find((t) => t.id === tid)?.messages ?? []).flatMap((m): Turn[] => (m.role === "user" ? [{ role: "user", text: m.text }] : "reply" in m ? [{ role: "assistant", text: [m.reply.title, ...m.reply.lines].join(" ") }] : []));
      const base: AgentReply = { agent: "operations", style: "opening", title: "", lines: [], work: ["Read the staff schedule"] };
      const live = mc.askSchedule(q, said.slice(-6), scheduleFilter(canvasView), savedModel()).then(
        (r): AgentReply => ({ ...base, title: r.text, scheduleButtons: r.buttons, ...((r.view || !tid) && { dashboard: SCHEDULE_DASH, view: r.view ? JSON.stringify(r.view) : undefined }) }),
        (): AgentReply => ({ ...base, title: "I couldn't read the schedule just now. Please ask again in a minute." }),
      );
      play(tid, q, base, { dashboard: SCHEDULE_DASH }, undefined, undefined, live);
    },
    [threads, canvasView, play, dashboards],
  );

  // ── Boards (Mon' Cafe) ──

  const keepBoard = useCallback(
    async (did: string, spec?: BoardSpec) => {
      const next = spec ?? dashboards.find((d) => d.id === did)?.preview;
      if (!next) return;
      await mc.saveBoard(did, next);
      setDashboards((ds) => ds.map((d) => (d.id === did ? { ...d, board: next, title: next.title, preview: undefined } : d)));
    },
    [dashboards],
  );
  const undoPreview = useCallback((did: string) => setDashboards((ds) => ds.map((d) => (d.id === did ? { ...d, preview: undefined } : d))), []);
  const addBoard = useCallback(async (spec: BoardSpec) => {
    const b: SavedBoard = { id: `board-${crypto.randomUUID().slice(0, 13)}`, spec, at: new Date().toISOString() };
    await mc.saveBoard(b.id, spec);
    setDashboards((ds) => [...ds, boardDashboard(b)]);
    return b.id;
  }, []);
  const saveAsNewBoard = useCallback(
    async (did: string) => {
      const d = dashboards.find((x) => x.id === did);
      if (!d?.board || !d.preview) throw new Error("There's no change to save.");
      const what = boardChanges(d.board, d.preview)[0];
      const title = d.preview.title === d.board.title && what ? `${d.board.title}, ${what.to === "Shown" || what.to === "Hidden" ? "my version" : what.to}`.slice(0, 60) : d.preview.title;
      const made = await addBoard({ ...d.preview, title });
      undoPreview(did);
      return made;
    },
    [dashboards, addBoard, undoPreview],
  );
  const deleteBoard = useCallback(
    async (did: string) => {
      await mc.saveBoard(did, null);
      savePin(account.id, did, false);
      setDashboards((ds) => ds.filter((d) => d.id !== did));
      setThreads((ts) => ts.map((t) => (t.dashboard === did ? { ...t, dashboard: undefined } : t)));
      setCanvas(null);
    },
    [account.id, setCanvas],
  );

  /** Mon' Cafe's chat agent: the work log lists the tools it really called, and figures it can't trace are flagged. */
  const askAgent = useCallback(
    (tid: string | null, q: string) => {
      const said = (threads.find((t) => t.id === tid)?.messages ?? []).flatMap((m): Turn[] => (m.role === "user" ? [{ role: "user", text: m.text }] : "reply" in m ? [{ role: "assistant", text: [m.reply.title, ...m.reply.lines, ...(m.reply.followUps?.length ? [`Choices: ${m.reply.followUps.join(" / ")}`] : [])].join(" ") }] : []));
      const base: AgentReply = { agent: "operations", style: "plain", title: "", lines: [], work: ["Read your question"] };
      // The board "this" means: the page Kori is beside, or the dashboard open next to this chat.
      const beside = aboutRef.current ? aboutRef.current.key.replace(/^dashboard:/, "") : tid && canvas?.startsWith("dash:") ? canvas.slice(5) : undefined;
      const opened = dashboards.find((d) => d.id === beside && d.board);
      // A template picked by name needs no model: it's built as it is.
      const template = TEMPLATE_IDS.find((t) => TEMPLATES[t].ask === q);
      if (template) {
        const spec = fromTemplate(template);
        const built = addBoard(spec).then(
          (did): AgentReply => ({ ...base, title: `${spec.title} is ready.`, lines: [`It shows ${TEMPLATES[template].about.charAt(0).toLowerCase()}${TEMPLATES[template].about.slice(1)}. Tell me what to change, like "Only show DoorDash".`], work: ["Built the dashboard from your payout reports"], dashboard: did, board: { id: did, kind: "built" } }),
          (e: unknown): AgentReply => ({ ...base, title: "I couldn't build that dashboard just now.", lines: [e instanceof Error ? e.message : String(e)] }),
        );
        return play(tid, q, { ...base, work: ["Reading your payout reports"] }, undefined, undefined, undefined, built);
      }
      const live = mc.chat(q, said.slice(-8), savedModel(), aboutRef.current?.label, opened && (opened.preview ?? opened.board)).then(
        async (r): Promise<AgentReply> => {
          const made: Pick<AgentReply, "board" | "dashboard" | "look"> = {};
          try {
            if (r.board?.kind === "built") {
              const did = await addBoard(r.board.spec);
              Object.assign(made, { dashboard: did, board: { id: did, kind: "built" } });
            } else if (r.board && opened?.board && !sameBoard(r.board.spec, opened.preview ?? opened.board)) {
              const to = r.board.spec;
              // Its own board that nobody pinned changes straight away; any other shows the change first.
              const kept = isBuiltBoard(opened.id) && !opened.pinned && !opened.preview;
              if (kept) await keepBoard(opened.id, to);
              else setDashboards((ds) => ds.map((d) => (d.id === opened.id ? { ...d, preview: to } : d)));
              Object.assign(made, { dashboard: opened.id, board: { id: opened.id, kind: "change", from: opened.board, to, kept } });
            }
          } catch (e) {
            return { ...base, title: "I worked it out, but couldn't save the dashboard.", lines: [e instanceof Error ? e.message : String(e)] };
          }
          const [first, ...rest] = r.text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
          const work = r.tools.filter((t) => t.tool !== "ask_owner").map((t) => `${t.ok ? "" : "Couldn't: "}${TOOL_WORK[t.tool] ?? t.tool}${typeof t.args.period === "string" ? ` (${t.args.period.replace(/_/g, " ")})` : typeof t.args.kind === "string" ? ` (${t.args.kind})` : ""}`);
          return {
            ...base,
            title: first ?? "",
            lines: rest,
            work: work.length ? work : ["Read your question"],
            ...(r.choices?.length && { followUps: r.choices }),
            ...(r.flow
              ? { link: { label: `Review ${r.flow.name} (${r.flow.on ? "on" : "off"}, ${r.flow.runs})`, href: r.flow.link } }
              : r.remembered?.length
                ? { link: { label: "See your preferences", href: "/settings?section=preferences" } }
                : r.tools.some((t) => t.tool === "get_payout_check" && t.ok) && { link: { label: "Orders to check (Excel)", href: "/api/moncafe/payouts" } }),
            ...made,
            ...(r.numbers.unverified.length && { look: { tone: "warning" as const, text: `Not found in KoreFi's numbers: ${r.numbers.unverified.join(", ")}. Treat these as estimates.` } }),
          };
        },
        (e: unknown): AgentReply => ({ ...base, title: "I couldn't answer just now.", lines: [e instanceof Error ? e.message : String(e)] }),
      );
      play(tid, q, base, undefined, undefined, undefined, live);
    },
    [threads, play, canvas, dashboards, addBoard, keepBoard],
  );

  /** The chat about the staff schedule, with the dashboard beside it. */
  const openScheduleChat = useCallback(() => {
    const known = threads.find((t) => t.dashboard === SCHEDULE_DASH);
    const tid = known?.id ?? id();
    if (!known) {
      const reply: AgentReply = { agent: "operations", style: "opening", title: "Ask me anything about the staff schedule, or tell me what to change.", lines: [], work: ["Opened the staff schedule"], followUps: ["Who needs cover?", "Show only Hyde Park and Oak Park", "Show me last month's first week"] };
      setThreads((ts) => [{ id: tid, title: "Staff schedule", agent: "operations", at: "Now", unread: false, dashboard: SCHEDULE_DASH, messages: [{ id: id(), role: "agent", reply, at: now() }] }, ...ts]);
    }
    setActiveId(tid);
    setCanvasView(null);
    setCanvasState(`dash:${SCHEDULE_DASH}`);
  }, [threads]);

  const openKori = useCallback(
    (key: string) => {
      setKori(true);
      const did = key.startsWith("dashboard:") ? key.slice(10) : null;
      if (did === SCHEDULE_DASH) return openScheduleChat();
      const built = did ? dashboards.find((d) => d.id === did)?.thread : undefined;
      const last = threads.find((t) => t.page === key || t.id === built);
      if (last) open(last.id);
      else newChat();
    },
    [threads, dashboards, open, newChat, openScheduleChat],
  );

  const askForFile = useCallback(
    ({ kind, runUrl, app }: { kind: AgentFileKind; runUrl: string; app?: string }) => {
      const asked = threads.find((t) => t.messages.some((m) => m.role === "agent" && "reply" in m && m.reply.fileAsk?.runUrl === runUrl));
      if (asked) return open(asked.id);
      // Schedule agent 2 always asks which app first (it's the start of its conversation); the others skip it once known.
      const reply = fileAskReply(kind, runUrl, kind === "staff" ? undefined : app);
      const tid = id();
      const title = `${reply.by} needs ${kind === "staff" ? "your staff list" : kind === "shifts" ? "today's shifts" : "the order list"}`;
      // Only the chat: the schedule opens beside it once the staff list is in (sendAgentFile).
      setThreads((ts) => [{ id: tid, title, agent: "operations", at: "Now", unread: false, messages: [{ id: id(), role: "agent", reply, at: now() }] }, ...ts]);
      setActiveId(tid);
      setCanvasView(null);
      setCanvasState(null);
    },
    [threads, open],
  );

  /** "We use Homebase" in a chat asking for a file: kept in Settings, and the ask names that app from now on. */
  const pickSchedulingApp = useCallback(
    (tid: string, q: string, ask: NonNullable<AgentReply["fileAsk"]>) => {
      const picked = SCHEDULING_APPS.find((a) => (a.id === "none" ? /^none\b|no (scheduling )?app/i.test(q) : new RegExp(`\\b${a.name.replace(/ /g, "\\s*")}\\b`, "i").test(q)));
      if (!picked) return false;
      const next: AgentReply = { ...fileAskReply(ask.kind, ask.runUrl, picked.id), work: [`Saved ${picked.id === "none" ? "that you send a sheet" : picked.name} as your scheduling app`] };
      play(tid, q, next, undefined, undefined, undefined, mc.saveKnowledge({ schedulingApp: picked.id }).then(() => next, () => next));
      return true;
    },
    [play],
  );

  const sendAgentFile = useCallback(
    (f: File | string) => {
      const thread = threads.find((t) => t.id === activeId);
      const ask = thread?.messages.flatMap((m) => (m.role === "agent" && "reply" in m && m.reply.fileAsk ? [m.reply.fileAsk] : [])).at(-1);
      if (!ask) return;
      const link = typeof f === "string";
      const name = link ? "the Google Sheet" : f.name;
      const by = ask.kind === "staff" ? "Schedule agent 2" : "Auto ordering";
      const base = { agent: "operations" as const, by, style: "answer" as const, work: [`Read ${name}`, "Checked its columns", "Handed it to the paused run"] };
      const staff = ask.kind === "staff";
      const live: Promise<AgentReply> = (link ? mc.sendSheetLink(f, ask.kind) : mc.sendFile(f, ask.kind)).then(
        (r) => ({
          ...base,
          title: `Got it: ${r.summary}.`,
          lines: staff
            ? ["I'm building next week's schedule now. The dashboard beside this chat fills in as it goes.", "Then it goes out on Telegram and WhatsApp: the summary to your managers, everyone's shifts to them. Whoever doesn't reply gets a call, and cover is chased for you."]
            : ["The Auto ordering run carries on from here, usually within a few seconds."],
          link: { label: "Watch the run", href: ask.runUrl },
          ...(staff && { dashboard: SCHEDULE_DASH }),
        }),
        (e: unknown) => ({ ...base, work: [`Read ${name}`], title: "I couldn't use that.", lines: [e instanceof Error ? e.message : String(e), "Send another, or paste a Google Sheet link."], fileAsk: ask }),
      );
      play(activeId, link ? f : "", { ...base, title: "Reading it…", lines: [] }, undefined, undefined, link ? undefined : [f.name], live);
    },
    [threads, activeId, play],
  );

  const send = useCallback(
    (text: string) => {
      const q = text.trim();
      if (!q) return;
      const thread = threads.find((t) => t.id === activeId);
      // A Google Sheet link pasted in a chat that's asking for a file (Auto ordering): it's the file.
      const sheet = /https:\/\/docs\.google\.com\/spreadsheets\/d\/[\w-]+\S*/.exec(q)?.[0];
      const fileAsk = thread?.messages.flatMap((m) => (m.role === "agent" && "reply" in m && m.reply.fileAsk ? [m.reply.fileAsk] : [])).at(-1);
      if (sheet && fileAsk) return sendAgentFile(sheet);
      if (thread && fileAsk && fileAsk.kind !== "order-list" && pickSchedulingApp(thread.id, q, fileAsk)) return;
      // A pointed-at card goes with this message only.
      const ref = pointed ?? undefined;
      setPointed(null);

      // No reports yet: say so. Never answer with another restaurant's numbers.
      if (sample) {
        play(activeId, q, noReportsYet(thread ? agentOf(thread.agent).id : answer(q).agent, account.name), undefined, ref);
        return;
      }

      // A customer: always the real assistant, on their own data. Nothing below is theirs.
      if (account.own) return askAgent(activeId, q);

      if (account.id === "moncafe" && !ref && (thread ? thread.dashboard === SCHEDULE_DASH : isScheduleAsk(q))) return askSchedule(activeId, q);

      // The leadership flows' scripted replies come first (lib/mvp3/flows): Masa's chargeback and payout weeks, an
      // agent asking for documents, and questions outside the connected data.
      if (!ref) {
        if (thread && checklistIn(thread.messages)) {
          const d = docsReply(q, thread, account);
          if (d) {
            const reply = d.reminder ? { ...d.reply, followOn: { ...d.reminder, at: "Sun, Nov 22" } } : d.reply;
            if (d.upload) play(activeId, "", reply, undefined, undefined, [d.upload]);
            else play(activeId, q, reply);
            return;
          }
        }
        if (account.teamPinned) {
          const m = masaReply(q, thread);
          if (m) return play(activeId, q, m);
        }
        if ((account.teamPinned || account.agentsOff) && OUT_OF_SCOPE.test(q.toLowerCase())) return play(activeId, q, outOfScope(thread ? agentOf(thread.agent).id : "finance"));
      }

      // In a chat that built a dashboard, a request about the dashboard reshapes it.
      // A pointed-at card names its dashboard and narrows "remove this" / "move it up" to that card.
      // A pointed-at report section: the agent can hide it, or bring hidden ones back. The report itself is fixed.
      if (ref?.report) {
        const r = ref.report;
        const hidden = hiddenCards[r] ?? [];
        const agent = thread ? agentOf(thread.agent).id : dashboards.find((d) => d.report === r)?.agent ?? answer(q).agent;
        const s = q.toLowerCase();
        if (/(show|bring back|unhide|restore).*(all|hidden|cards|back)/.test(s) && hidden.length) {
          setHiddenCards((h) => ({ ...h, [r]: [] }));
          play(activeId, q, { agent, title: `Showing every card on ${REPORTS[r].title}`, lines: [`Brought back ${hidden.join(", ")}.`], work: [`Updated ${REPORTS[r].title}`], report: r }, undefined, ref);
        } else if (/(remove|hide|drop|delete|take out|get rid|don.?t need|no more)/.test(s)) {
          setHiddenCards((h) => ({ ...h, [r]: [...new Set([...(h[r] ?? []), ref.title])] }));
          play(activeId, q, { agent, title: `Hid ${ref.title}`, lines: [`${ref.title} is off ${REPORTS[r].title}, here and on your sidebar. Ask me to show it again any time.`], work: [`Updated ${REPORTS[r].title}`], report: r, followUps: ["Show all cards again"] }, undefined, ref);
        } else {
          play(activeId, q, {
            agent,
            title: `About ${ref.title}`,
            lines: [`I can hide this card from ${REPORTS[r].title}, or bring hidden cards back. Changing what's inside a report card isn't something I can do yet.`],
            work: [`Looked at ${ref.title}`],
            report: r,
            followUps: ["Hide this card", ...(hidden.length ? ["Show all cards again"] : [])],
          }, undefined, ref);
        }
        return;
      }
      // Asked beside a dashboard: it's that one. Not Mon' Cafe's, whose layouts are fixed: its chat says so instead.
      const beside = account.id !== "moncafe" && aboutRef.current?.key.startsWith("dashboard:") ? aboutRef.current.key.slice(10) : undefined;
      const dashId = ref?.dash ?? thread?.dashboard ?? beside;
      const dash = dashId ? dashboards.find((d) => d.id === dashId) : undefined;
      const c = dash && !dash.board ? customize(q, dash, ref?.widget) : null;
      if (dash && c) {
        const title = c.title ?? dash.title;
        if (c.pin !== undefined) savePin(account.id, dash.id, c.pin);
        setDashboards((ds) => ds.map((d) => (d.id === dash.id ? { ...d, config: c.config, title, pinned: c.pin ?? d.pinned, updated: now() } : d)));
        if (c.automation) setAutomation(dash.id, c.automation);
        const kept = c.config.stores.length ? ` It covers ${outletsLabel(dashStores(c.config))} only.` : "";
        const lines = c.automation
          ? [`Every run I'll ${where(c.automation, title)}.${kept} You can change this in the agent's Triggers.`]
          : [`Now showing ${scopeSentence(c.config)}.${c.pin ? " It's in your sidebar under Pinned." : ""}`];
        play(activeId, q, {
          agent: dash.agent,
          title: c.automation ? `Done. ${c.automation.schedule}` : c.changes.length === 1 ? c.changes[0] : "Dashboard updated",
          lines,
          work: c.automation ? ["Set the schedule on Chargeback recovery", "Turned on email and dashboard updates"] : ["Rebuilt the dashboard"],
          dashboard: dash.id,
          automation: c.automation,
          followUps: c.automation ? ["Add the latest chargebacks", "Top 10 outlets"] : dash.pinned || c.pin ? ["Every Thursday at 8 AM, email me this and update the dashboard"] : ["Pin it to my sidebar"],
        }, undefined, ref);
        return;
      }
      // Pointed at a card but asked for nothing it can do: say what it can change about that card.
      if (dash && ref?.widget) {
        const t = widgetTitle(ref.widget);
        play(activeId, q, {
          agent: dash.agent,
          title: `About ${t}`,
          lines: [`I can remove this card, move it up or down, or narrow it to one app, some outlets or fewer weeks (that changes the whole dashboard).`],
          work: [`Looked at ${t}`],
          followUps: [CARD_ASKS[ref.widget], "Move it to the top", "Remove it"],
        }, undefined, ref);
        return;
      }

      // In a chat with a report (P&L Summary…), "pin it" pins it and "every Monday at 8 AM email me" schedules it.
      const lastReport = thread && [...thread.messages].reverse().find((m) => m.role === "agent" && "reply" in m && m.reply.report);
      const report = lastReport && "reply" in lastReport ? lastReport.reply.report : undefined;
      if (report) {
        const did = `report-${report}`;
        const existing = dashboards.find((d) => d.id === did);
        const title = REPORTS[report].title;
        const schedule = parseSchedule(q);
        const pinAsk = /\bunpin\b/i.test(q) ? false : /\bpin\b|sidebar/i.test(q) ? true : undefined;
        if (schedule || pinAsk !== undefined) {
          const agent = existing?.agent ?? agentOf(thread!.agent).id;
          if (schedule) {
            let email = /e-?mail|mail|inbox/i.test(q);
            let dashboard = /dashboard|update|refresh|pin|sidebar/i.test(q);
            if (!email && !dashboard) email = dashboard = true;
            const a: Automation = { schedule, email, dashboard };
            setAutomation(did, a);
            play(activeId, q, { agent, title: `Done. ${schedule}`, lines: [`Every run I'll ${where(a, title, true)}.`], work: [`Scheduled the ${title}`], report, automation: a });
          } else {
            pinReport(report, pinAsk!);
            play(activeId, q, { agent, title: pinAsk ? `${title} pinned to your sidebar` : `${title} unpinned`, lines: [pinAsk ? "It's under Pinned in the sidebar and opens full page. Want it on a schedule too?" : "It's off your sidebar. Ask me to pin it again any time."], work: ["Updated your sidebar"], report, followUps: pinAsk ? ["Every Monday at 8 AM, email me this and update it"] : undefined });
          }
          return;
        }
      }

      // "Run Chargeback recovery" from any chat runs that agent.
      if (/^(run|start)\b/i.test(q)) {
        const name = q.replace(/^(run|start)\s+(the\s+)?/i, "").toLowerCase();
        const skill = name && FOLDERS.flatMap((f) => f.skills).find((s) => (name.includes(s.name.toLowerCase()) || s.name.toLowerCase().includes(name.replace(/ agent$/, ""))));
        const w = skill && getWorkflow(skill.id);
        // Mon' Cafe's agents are real, and a run can message staff: it's started from the agent's page, never made up here.
        if (w && account.id === "moncafe")
          return play(activeId, q, { agent: "operations", style: "plain", title: `You can run ${w.title} from its page.`, lines: ["A run can send real messages, so I don't start one from here."], work: [`Found ${w.title}`], link: { label: `Open ${w.title}`, href: `/agent?id=${w.id}` } });
        if (w) return runAgent(w);
      }

      // Mon' Cafe: everything else goes to the real agent (api/moncafe/chat), which reads the data with tools and
      // drafts flows ("every Monday send me…"): saved off, after at most two choice questions.
      if (account.id === "moncafe" && !ref) return askAgent(activeId, q);

      // "Send this to the manager" right after an outlet's reply means that outlet.
      const lastOutlet = thread && [...thread.messages].reverse().find((m) => m.role === "agent" && "reply" in m && m.reply.outlet);
      const dived = lastOutlet && "reply" in lastOutlet ? lastOutlet.reply.outlet : undefined;
      if (dived && /(send|share|email).*(manager|sheet)|(manager|sheet).*(send|share)/i.test(q) && !findOutlets(q, [dived]).length) {
        play(activeId, q, outletSheet(dived), undefined, ref);
        return;
      }

      // Labor: KoreFi has no hours or pay, so the agent asks for the files first (lib/mvp3/labor).
      const laborChat = !!thread && isLaborThread(thread.messages);
      if (laborChat && /(where|how).*(find|get|export|download)|which files/i.test(q)) return play(activeId, q, laborHowTo(), undefined, ref);
      if (laborChat && /(square|toast)/i.test(q) && /(why|can.?t|use)/i.test(q)) return play(activeId, q, laborWhyNotSquare(), undefined, ref);
      if (laborChat && /add (my )?(staff )?schedule/i.test(q)) return play(activeId, q, laborAddSchedule(filesIn(thread!.messages)), undefined, ref);
      if (laborChat && /(every|weekly|email me)/i.test(q)) return play(activeId, q, laborScheduled(), undefined, ref);
      const laborOutlet = laborChat && /why/i.test(q) ? findOutlets(q)[0] ?? findOutletLoose(q)[0] : undefined;
      if (laborOutlet) return play(activeId, q, laborOutletWhy(shortStore(laborOutlet)), undefined, ref);
      if (isLaborAsk(q) && !laborChat) return play(activeId, q, laborNeedsData(), activeId ? undefined : { title: LABOR_AGENT }, ref);

      play(activeId, q, answer(q), undefined, ref);
    },
    [activeId, threads, dashboards, pointed, hiddenCards, play, setAutomation, getWorkflow, runAgent, pinReport, sample, account, askSchedule, askAgent, sendAgentFile, pickSchedulingApp],
  );

  const upload = useCallback(
    (files: string[], text?: string) => {
      if (!files.length) return;
      const q = text?.trim() ?? "";
      const thread = threads.find((t) => t.id === activeId);
      const named = files.length === 1 ? files[0] : `${files.length} files`;
      if (sample) {
        play(activeId, q, { agent: thread?.agent ?? "operations", title: `Got ${named}`, lines: [`I'll read it alongside your first ${account.name} reports, once they arrive.`], work: files.map((f) => `Saved ${f}`) }, undefined, undefined, files);
        return;
      }
      if (account.own) {
        play(activeId, q, { agent: "operations", style: "plain", title: "I can’t read files in chat yet.", lines: ["Add menus, supplier lists and sales files in Setup, and I’ll use them from then on."], work: [`Got ${named}`], link: { label: "Open Setup", href: "/welcome" } }, undefined, undefined, files);
        return;
      }
      if (thread && checklistIn(thread.messages)) {
        const r = docsAfterUpload(thread, files[0], account);
        if (r) return play(activeId, q, r, undefined, undefined, files);
      }
      const laborChat = !!thread && isLaborThread(thread.messages);
      if (laborChat || files.some(looksLabor) || isLaborAsk(q)) {
        const all = [...(laborChat && thread ? filesIn(thread.messages) : []), ...files];
        play(activeId, q, laborAfterUpload(all, files), activeId ? undefined : { title: LABOR_AGENT }, undefined, files);
        return;
      }
      play(activeId, q, { agent: thread?.agent ?? "finance", title: `Got ${named}`, lines: ["I've passed it to KoreFi to add to your reports. I'll post here once it's in."], work: files.map((f) => `Read ${f}`) }, undefined, undefined, files);
    },
    [activeId, threads, play, sample, account],
  );

  const ask = useCallback(
    (question: string) => {
      const asked = threads.find((t) => t.messages[0]?.role === "user" && t.messages[0].text === question);
      if (asked && !TEMPLATE_IDS.some((t) => TEMPLATES[t].ask === question)) return open(asked.id); // A template builds a new dashboard each time.
      if (account.own || (account.id === "moncafe" && !sample && !isScheduleAsk(question))) return askAgent(null, question);
      const scripted = account.teamPinned ? masaReply(question, undefined) : null;
      play(null, question, scripted ?? (isLaborAsk(question) ? laborNeedsData() : answer(question)), isLaborAsk(question) ? { title: LABOR_AGENT } : undefined);
    },
    [threads, open, play, account, sample, askAgent],
  );

  const active = threads.find((t) => t.id === activeId) ?? null;
  const busy = !!active?.messages.some((m) => "pending" in m);
  const value = useMemo<Ctx>(
    () => ({ kori, openKori, closeKori, about, setAbout, threads, active, open, newChat, send, upload, ask, busy, canvas, setCanvas, canvasOutlets, canvasView, setCanvasView, expanded, setExpanded, pointed, setPointed, hiddenCards, getWorkflow, saveWorkflow, created, newAgent, duplicateAgent, runAgent, openRun, dashboards, pinDashboard, openDashboard, openScheduleChat, askForFile, sendAgentFile, pinReport, setAutomation, keepBoard, undoPreview, saveAsNewBoard, deleteBoard, boardsReady: account.own ? ownFor === account.id : account.id !== "moncafe" || boardsFor === account.id, sheetsSent, markSheetSent, sample }),
    [kori, openKori, closeKori, about, setAbout, threads, active, open, newChat, send, upload, ask, busy, canvas, setCanvas, canvasOutlets, canvasView, expanded, pointed, hiddenCards, getWorkflow, saveWorkflow, created, newAgent, duplicateAgent, runAgent, openRun, dashboards, pinDashboard, openDashboard, openScheduleChat, askForFile, sendAgentFile, pinReport, setAutomation, keepBoard, undoPreview, saveAsNewBoard, deleteBoard, boardsFor, ownFor, account.own, account.id, sheetsSent, markSheetSent, sample],
  );
  return <AgentsContext.Provider value={value}>{children}</AgentsContext.Provider>;
}
