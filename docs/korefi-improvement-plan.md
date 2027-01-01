# KoreFi improvement plan, from the Concourse teardown

## Context

The Concourse teardown (`docs/concourse-teardown.md`) and scorecard (`docs/concourse-vs-korefi.md`) put **Concourse at 76 and KoreFi at 56**. They tie at 61 when restaurant features and channels are weighted for owners. KoreFi loses on the agent itself:
- the web chat is regex + canned replies (`src/lib/mvp3/agents.ts`, "Prototype only: no model");
- AI calls are single requests with no tools (`src/lib/moncafe/server/ai.ts`);
- there are no sub-agents, no persisted threads, no per-figure trace, and no real data layer.

KoreFi wins on restaurant logic (schedule, cover, ordering, labor, P&L by channel, chargebacks) and on field channels (Telegram, WhatsApp, calls, voice).

Goal: keep those strengths and add Concourse's agent pattern on top of the **real Mon' Cafe engine** (`src/lib/moncafe/**`), not the demo.

Rules carried over from earlier decisions:
- Owner dashboards stay report-only (memory: feedback_report_only_ui).
- Chat may *offer* actions; the backend or ops does the fixing.
- Numbers always come from code, never from the model.

## The target flow (what an owner experiences)

```
Owner asks (web / Telegram / voice)
  → Main agent: answers fast from tools (sales, P&L, chargebacks, labor)        [P0-1]
       numbers filled in from tool output, each with a source + audit trail    [P0-2]
  → or, for big jobs: writes a brief, starts a background thread, says so      [P1-3]
       background thread: tools → computes in code → updates dashboard → reports back
  → Owner: "send me this every Monday"
       agent asks 1–2 choice questions → creates a draft flow (off)            [P1-4]
       owner turns it on → runs deliver to Telegram / dashboard
  → Memory + company settings make the next answer fit                        [P1-5, P2-8]
```

## Priorities

Effort: S ≈ 1–3 days, M ≈ 1–2 weeks, L ≈ 3+ weeks. "+pts" = expected change in KoreFi's score.

### P0 — make the chat a real agent (highest impact)

**P0-1 Tool-calling agent chat (Mon' Cafe first)** — M, +6
- Add `askWithTools({messages, tools})` to `src/lib/moncafe/server/ai.ts`, using the OpenAI-compatible `tools` / `tool_calls` format, with a loop of at most ~6 rounds.
- Tools wrap existing code; nothing new is computed:
  - `get_sales` / `get_chargebacks` (`server/data.ts`)
  - `build_pnl` (`server/pnl.ts`)
  - labor checks (`server/labor.ts`)
  - `find_insights` (`server/insights.ts`)
  - `get_schedule` (`server/schedule.ts`)
  - knowledge lookup (`server/knowledge.ts` `withKnowledge`)
- New route `/api/moncafe/chat`. In `AgentsProvider.tsx` `send`, route Mon' Cafe messages to it; other demo accounts keep the regex path.
- The real tool steps feed the existing "work log" UI (`play()`), so the steps shown become true.

**P0-2 Figure trace and audit panel** — M, +2
- Each tool returns `figures[]` as `{id, label, value, display, source, step}`.
- The model may only cite figure ids, and the server fills in the values. This also fixes the voice assistant (`server/assistant.ts`) and `ask` steps that state numbers from raw JSON.
- An "Audit" side panel reuses `builder/Readable.tsx` to show steps, inputs and figures.

### P1 — background work, flows from chat, settings

**P1-3 Persisted threads + background sub-agent threads** — M/L, +2
- New Supabase tables `mc_threads` and `mc_messages` (with `supabase/moncafe.sql`). This also fixes chats being lost on reload.
- New tool `start_thread(title, brief)`: it queues a thread that the existing 10-second clock (`src/instrumentation.ts` → `server/scheduler.ts`) picks up. The thread runs the P0-1 loop, then `report_to_main_chat` posts the result back to the main thread.
- The thread tabs UI already exists in mvp3 and gets wired to these tables.

**P1-4 Chat builds flows** — M, +1
- New tool `draft_flow(templateId, params)` that reuses `TEMPLATES` in `src/lib/moncafe/pieces.ts` and `skillFlow` in `server/agents.ts`. The flow is saved as a draft and left off.
- Before drafting, the agent asks 1–2 multiple-choice questions, reusing the chips pattern from `scheduleAsk.ts`.
- Add a timezone to schedule triggers; today `scheduler.ts:73-89` uses server time.

**P1-5 Company settings in every answer** — S, +1
- Org settings: timezone, currency, week start (restaurants report by week), outlets.
- Stored in the knowledge row and injected by `withKnowledge`.

### P2 — data, memory, outputs

**P2-6 Real data layer for uploads** — L, +2
- A CSV/XLSX upload (`server/files.ts`) becomes a per-org Supabase table, plus a column description the AI writes at upload.
- New read-only `query_table` tool (typed filters/aggregates, not raw SQL at first).
- Ops' 3PD and POS uploads land here and replace the generated data in `server/data.ts`.

**P2-7 Source profiles** — S (after P1-3)
- On connect or upload, a background thread profiles the source (outlets, date range, freshness, oddities) and saves it to the knowledge base.

**P2-8 Memory + owner skills** — M, +1
- A nightly job on the scheduler summarises the day's chats into memories, shown and editable in `KnowledgeBase.tsx`.
- Knowledge sections become `/` skills in chat.

**P2-9 Dashboard versions + share link** — M, +2
- Keep a history of `state.dashboard` (`engine.ts:134-153`) instead of only the latest.
- Add a read-only share link, and an AI note per version.

### P3 — before real customers

**P3-10 Multi-tenant auth, roles, usage** — L, +2
- Supabase auth, an `org_id` on the `mc_*` tables with RLS (today it is hardcoded `'moncafe'`), roles (owner / manager / ops), and per-org AI usage metering.

**P3-11 Real connectors** — L, +1
- Toast/Square API, then 3PD through the P2-6 upload pipeline.

### Projected score

| After | KoreFi |
| --- | --- |
| Today | 56 |
| P0 | ~63 |
| P0 + P1 | ~69 |
| + P2 | ~75 |
| + P3 | ~79 (above Concourse's 76, while keeping the restaurant lead) |

## Recommended start

**P0-1, then P0-2.** Everything else (sub-agent threads, flows from chat, source profiles) is a tool inside that loop, so the loop comes first.

## Verification (per feature, when built)

- **P0-1:** on `npm run dev`, Mon' Cafe, ask "What was last week's P&L by channel?". The reply's figures must match `build_pnl` output, and the work log must show the real tool calls. Other accounts still get demo replies.
- **P0-2:** every number in a reply opens to its figure record in the Audit panel; there are no numbers the model typed itself.
- **P1-3:** a reload keeps the threads; a background thread finishes on the scheduler and posts back to the main thread.
- **P1-4:** "send me chargebacks every Monday 8am" creates a draft flow that is off, visible in the builder with the right timezone.
- Run the type check (`npx tsc --noEmit`) after each step; no Prettier (memory: project_no_prettier).

## Agents and workflow builder — what's lagging, in build order

Builder today: Mon' Cafe engine (`src/lib/moncafe/**`) with an Activepieces-style canvas (`builder/Canvas.tsx`), fixed piece actions, `{{step_N['key']}}` references, a 10-second scheduler clock and server-time schedules. Concourse's workflows are simpler, but each step is an agent with tools. Build order:

1. **AI Agent step with tools** — BUILT 2026-12-09. New `ai/agent` action ("AI Agent" in the AI tab). It gets plain-English instructions and a tool set (all / sales / labor), calls the existing report code (`get_sales`, `get_chargebacks`, `get_costs`, `check_labor`, `get_restaurant_info`) in a loop of at most 6 rounds (`server/agent.ts`), and every figure in its answer is checked against the tool output. The canvas preview shows "Looked at: …" and any figure not found in KoreFi's numbers.
2. **Build and edit flows from chat** — BUILT 2026-12-09. Mon' Cafe chat messages (and home-page asks) go to `/api/moncafe/chat` (`chatAgent` in `server/agent.ts`): it answers with the data tools, and builds flows with `ask_owner` (one choice question at a time, at most 2; never picks a time itself), `draft_flow` (schedule → AI Agent → Telegram, saved OFF), `list_flows` and `change_flow_schedule`. The reply links to the draft (`/agent?id=flow:<id>&tab=workflow`), the work log lists the real tool calls, and figures not found in the tool output show as a warning. Staff-schedule chats keep their own route.
3. **Plain-English canvas** — BUILT 2026-12-09. Step panel fields show earlier steps' data as words: a field that holds only one value is a chip ("Week from 9. Wait for the manager to invite staff", Change / clear); mixed text shows ⟦Week · step 9⟧ labels that convert back to code on save (Backspace removes a whole label), with a line naming the steps. "Show data as code" (Advanced, remembered per browser) shows `{{step_N['key']}}`. Canvas cards no longer print references ("Calls whoever didn't reply"). Helpers: `toPlain` / `fromPlain` in `builder/Readable.tsx`.
4. **"Ask a manager" approval step + branch/condition** — BUILT 2026-12-09. New piece "Ask a manager" (`approval/ask`, `server/approvals.ts`): sends a question with up to 4 buttons to the owner or a named manager on Telegram and pauses the run (no new table: the question lives on the waiting step; the tap `ask:<id>:<n>` is written there and the clock resumes the run). Times out to "If nobody answers". Any step can have "Only run this step if…" (`_if_value/_if_check/_if_compare` in its input; is / is not / contains / more than / less than / empty): a failed check skips the step and everything that depends on it, with the reason on the run; two opposite checks make an if/else. Template "Sales note, approved first" shows it.
5. **Better triggers** — BUILT 2026-12-09.
   - Time zone: Settings → Restaurant (`Knowledge.timezone`, default America/Chicago). The scheduler fires daily/weekly schedules on the restaurant's wall clock (`zoned` / `atZoned` in `lib/moncafe/time.ts`, daylight saving included); the canvas, step panel, How it works and the chat's date name it. Still on the server clock: shift timing inside cover/ordering/labor (move with #6).
   - When a file arrives (`korefi/new_file`): a staff list, shifts or order list sent in the KoreFi chat or Telegram starts the agent; unasked files are recognised by their columns.
   - When a number crosses a line (`korefi/threshold`): sales vs the same day last week (%), yesterday's net sales, last week's chargebacks, people going into overtime. Measured every 15 min, fires once per crossing (`state.thresholdOver`).
   - When a web request arrives (`http/webhook`): `/api/moncafe/hooks/<flow>?key=…`, key is an HMAC of the flow id (MONCAFE_HOOK_SECRET, else GATE_SECRET / the Supabase key), let through the site gate, 202 on start. The step panel shows and copies the address.
   - Code: `server/events.ts`.
6. **Run for real** — BUILT 2026-12-09.
   - Restaurant clock: the server process keeps its local time as Settings → Restaurant's time zone (`setRestaurantClock` in `server/knowledge.ts`, set on every knowledge read and save), so shift timing in cover / ordering / labor (getHours, getDay, localDay) is restaurant time on any host. On this Mac (IST) the engine now runs on Chicago time.
   - Catch-up: a daily/weekly run missed while the server was off is made up once when it's back, up to 12 h late, marked `caughtUp`; never one due before the flow was published (`lastDue` in `server/scheduler.ts`).
   - Failure alerts: a run that started on its own and failed (or gave up waiting after a day) messages the owner's Telegram chat, at most once an hour per agent (`alertFailure` in `server/engine.ts`, `state.alertedAt`). Test runs don't alert.
   - Hosted clock: `GET /api/moncafe/cron` with `Authorization: Bearer $CRON_SECRET` (Vercel Cron) or `x-cron-secret` runs one tick and waits for the runs it started (`tickOnce`, `runsSettled`); let through the site gate. To host: set CRON_SECRET and MONCAFE_ALLOW_REMOTE=true, and call it every minute (Vercel Pro cron `* * * * *`, or an external pinger; Vercel Hobby crons run once a day only).
7. **Version history + rollback, and figure trace** — BUILT 2026-12-09.
   - Versions: each Publish keeps a numbered version in `state.versions` (newest first, 20 kept; a flow published before history began keeps that one as version 1) with a note of what changed (`describeChanges` in `pieces.ts`: trigger, added / removed / renamed steps, changed settings). Builder header → Versions: notes, steps, Live tag, Restore (copies it into the draft; Publish makes it run). Each run's trigger entry records the version it ran (`version`, "draft" for test runs); the run banner says "ran version 3".
   - Figure trace: in a run, a step's details list each figure it sent or showed and the earlier step › field it came from (click to open that step); figures from no earlier step are flagged. Dates, clock times and id fields are ignored. AI Agent steps show their own check (answer vs what they looked up). Shared rules in `lib/moncafe/figures.ts`, also used by the agent's number check.
8. **One builder** — BUILT 2026-12-09 (for Mon' Cafe; demo accounts Masa, Taco Pros and Saffron keep the old `WorkflowEditor`).
   - The 10 Mon' Cafe agents that only existed in the old editor (payouts, journal entries, 3-way recon, benchmark, budget vs actual, consumption, inventory forecast, price variance, pricing, promo) are now real draft flows: schedule → AI Agent → Telegram (`AGENT_DRAFTS` in `pieces.ts`). They are created off; each AI Agent job says which data KoreFi doesn't have yet and must say what it couldn't check, never estimate. Every Mon' Cafe agent card now opens the one builder.
   - Payout reconciliation left that list on 2026-12-17: it now matches every delivery order between the apps and the POS by order ID (`server/payouts.ts`, orders from `server/orders.ts`), explains the week's money and sends it on WhatsApp on Thursdays. No AI step. Still a draft: both sides are sample data. The chat answers from it (`get_payout_check`) and links the Excel of orders to check (`/api/moncafe/payouts`). Test: `scripts/moncafe-payout-test.ts`.
   - Mon' Cafe no longer shows the mock sample drafts on the Agents page.
   - New trigger: Every month (day 1–31, clamped to the month's last day), also offered by the chat's draft_flow.
9. **Per-step data access and write approvals** — BUILT 2026-12-09.
   - Each step says what it can read, what KoreFi view it updates, and who it sends to (`accessOf` in `lib/moncafe/access.ts`): a "Data access" box in the step panel, and a "To …" row on canvas cards for sending steps.
   - Steps that send to someone (Telegram, WhatsApp, calls, email, web requests, Ask a manager, Chase cover) need the owner's approval: Publish opens "Approve before it goes live" (what the agent reads, updates and sends) and records a fingerprint of each approved step in `state.approved`. Any later change to that step (recipient, message, anything) asks again; the publish route refuses unapproved sends (409).
   - Not asked again: steps already live before approvals began (until changed), and KoreFi's ready-made agents, which start approved. Dashboard updates need no approval (the owner's own view).
