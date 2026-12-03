# Mon' Cafe automations (branch `moncafe-automations`)

A working, free copy of Activepieces' core for one org, Mon' Cafe. It covers flows, connections, runs, schedules and
Telegram triggers. Every other org keeps the demo data. Format notes: [activepieces-template-format.md](activepieces-template-format.md).

## Setup (once)

1. **Supabase:** in SQL Editor, run `supabase/moncafe.sql`. It creates `mc_connections`, `mc_flows` and `mc_runs`,
   with RLS on and no policies, so only the service-role key can read them.
2. **Keys:** copy `supabase/moncafe.env.example` into `.env.local` and fill in the Supabase URL, the service-role key
   and an AI key (Gemini free key, or OpenCode).
3. Restart `npm run dev`, then switch to **Mon' Cafe** in the top bar.
4. **Integrations → Telegram:** create a bot with @BotFather and paste the token. Message the bot, press **Find my chat**,
   then press **Send test**.
5. **Agents → Chargeback recovery** opens its flow, which is published and on from the start and sends to Telegram
   every Thursday at 8 AM. **New agent** creates another flow from a template.

## Agents are flows

For Mon' Cafe, an agent is a flow. Chargeback recovery (`TEMPLATES` → `skillId: "chargebacks"`) is created the
first time it's opened (`POST /api/moncafe/agents/chargebacks`). The Agents page shows its real state: Running
means published and on. Flows made from templates appear as agents too, under `/agent?id=flow:<id>`.
`/automations` now redirects to `/agents`.

**Pinned dashboard:** the KoreFi step **Update Dashboard** stores `state.dashboard` on the flow, holding the pin flag,
the summary text and the time. For Mon' Cafe, `AgentsProvider` reads it when the page loads and whenever the tab
regains focus. The Chargebacks dashboard (`dash-chargebacks`) then shows in the sidebar under Dashboards, with
"Latest from Chargeback recovery" above the usual Overview and Transactions. Its schedule button opens the flow
instead of the demo schedule editor. Chargeback recovery runs: data → AI → Update Dashboard → Telegram.

## Builder (Activepieces, reverse-engineered)

`src/components/moncafe/builder/` copies Activepieces' builder:
- **Top bar:** breadcrumb (rename or delete under ▾), Runs, and a status dot.
- **Banner:** "You have unpublished changes" + **Publish**. Once published, it shows the on/off switch.
- **Canvas:** dotted, with a Trigger tab, 290px nodes, a "+" on each connector, End, Incomplete badges, a
  "Complete N steps" pill, a ▾ menu on each node (Replace, Duplicate, Delete), and a toolbar for zoom, fit,
  grab and select.
- **Step picker:** search, Explore / AI & Agents / Apps / Utility tabs, pieces on the left and actions on the right.
- **Step panel:** rename, version, previous / next, action select, fields, Error handling (Continue on Failure,
  Retry on Failure), and **Test Step** (⌘G) with its output.
- **Data Selector:** opens when a field is focused and shows earlier steps' sample data. A click inserts
  `{{step_N['key']}}`.
- **Test Flow** runs the draft. **Recent Runs** opens a run on the canvas, with each step's input and output.

Draft vs published: the builder autosaves the draft (`mc_flows.definition`). Publish copies it to
`state.published`, and only that published copy runs on schedules or Telegram. Test Flow and Test Step use the
draft. Sample data lives in `state.samples`. No schema change was needed, because everything new sits in the
`state` jsonb.

## How it works

| Part | File |
|---|---|
| Pieces, flow format, templates (shared) | `src/lib/moncafe/pieces.ts` |
| Engine: `{{step_N[...]}}` references, step runner, run log | `src/lib/moncafe/server/engine.ts` |
| Clock: due schedules, Telegram polling every 10 s | `src/lib/moncafe/server/scheduler.ts`, started by `src/instrumentation.ts` |
| Telegram Bot API / AI (Gemini or OpenCode, OpenAI-compatible) / Supabase REST | `server/telegram.ts`, `server/ai.ts`, `server/db.ts` |
| Mon' Cafe sales data (generated, repeatable) | `server/data.ts` |
| API | `src/app/api/moncafe/**/route.api.ts` |
| UI | `src/components/moncafe/builder/` (the builder), `AgentFlow.tsx` (agent → flow routing), `TelegramDetail.tsx`; hooks in `AgentsPage`, `AgentEditorRoute` and `IntegrationsDirectory` |

- **Local only.** Runs happen inside `npm run dev`. Schedules fire only while it's running, and a daily run missed
  by more than 10 minutes is skipped. Telegram uses polling (`getUpdates`), so it needs no public URL. A bot with a
  webhook set can't be polled.
- **The API answers only on localhost.** It has no sign-in. Set `MONCAFE_ALLOW_REMOTE=true` only behind auth.
- **Secrets:** the bot token lives in `mc_connections.secret` and is never sent to the browser or saved in run logs.
- **Static site:** `route.api.ts` is only a page extension in normal mode (`next.config.ts`), so the GitHub Pages
  export skips the API. There, `/automations` explains that the engine isn't running.
- **Pieces:** Schedule (every week, every day, every N minutes), Telegram (new message trigger, send message),
  KoreFi (get chargebacks over N weeks, using the same generator as the Chargeback dashboard; get sales),
  AI (Gemini or OpenCode), and HTTP request.
- **Not built yet:** branches (Router) and loops, a minimap, notes, version history, and Vercel deployment
  (webhooks plus cron).
