# Concourse vs KoreFi — comparison and score

Date: 2026-12-09. Concourse facts: [concourse-teardown.md](concourse-teardown.md) (live walk-through). KoreFi facts: a code survey of this repo (`src/lib/moncafe/**` real engine, `src/lib/mvp3/**` + `src/components/mvp3/**` demo).

**Score: Concourse 76 / 100, KoreFi 56 / 100.** Concourse wins on the agent platform: orchestration, data layer, traceability and multi-user. KoreFi wins on restaurant depth and on reaching staff where they work (Telegram, WhatsApp, calls, voice). Weighted for restaurant owners (domain and channels counted double), the two tie at 61 each.

How to read the scores: 0–10 per dimension, multiplied by the weight. KoreFi is scored on what **really runs** (the Mon' Cafe engine), not on the scripted mvp3 demo.

## Scorecard

| # | Dimension | Weight | Concourse | KoreFi | Why |
| --- | --- | --- | --- | --- | --- |
| 1 | Agent orchestration | 15 | 9 | 3 | Concourse: one main agent writes a brief → a sub-agent thread → `report_to_main_chat`, with real tool calling and background jobs. KoreFi: web chat is regex-routed canned replies (`src/lib/mvp3/agents.ts`, "Prototype only: no model"); real LLM use is single request/response with no tools API (`src/lib/moncafe/server/ai.ts`); schedule chat uses a JSON "look/change" format, not real tool calling. |
| 2 | Data layer and connectors | 15 | 9 | 4 | Concourse: Snowflake database per company, CSV → table, Nango/Plaid/OAuth/MCP, ~100 connectors, SQL tools. KoreFi: Supabase for flows only; public Google Sheets stand in for POS/3PD/payroll; sales and chargebacks are generated (`data.ts`); no warehouse, no SQL over business data; 3PD data comes in by ops upload. |
| 3 | Numeric accuracy and traceability | 15 | 9 | 6 | Both compute numbers in code (Concourse: SQL + code sandbox; KoreFi: `pnl.ts`, `labor.ts`, `insights.ts`). Concourse adds a per-figure audit log (37 figures traced to source or formula). KoreFi has per-step input/output in Runs but no per-figure trace, and the voice assistant / `ask` steps / schedule chat let the LLM state figures from raw JSON. Concourse missed our planted September anomaly. |
| 4 | Workflows and automation | 10 | 7 | 7 | Concourse: built from chat (2 clarifying questions), React Flow graph, schedule with timezone, per-node data access, write approvals, test node; few node types seen. KoreFi: real engine with parallel DAG, retries with backoff, continue-on-failure, pauses/waits, Test Step with samples, draft/published, 9 templates, real actions (Telegram, WhatsApp, calls). But it isn't built from chat, has no timezone, and no branches/loops. |
| 5 | Outputs (artifacts / dashboards) | 10 | 8 | 5 | Concourse: AI-generated HTML pages, versioned, shareable, preview → self-edit → publish, refreshed by a workflow. KoreFi: polished hand-coded React dashboards fed by `update_dashboard`; latest copy only, no versions or sharing; pin/schedule/email are in-memory demo. |
| 6 | Memory, skills, company context | 10 | 8 | 5 | Concourse: learned memories, nightly "Dreaming", `SKILL.md` packages, fiscal year / currency / timezone applied to every answer. KoreFi: a rich restaurant knowledge base injected into every prompt (`knowledge.ts` `withKnowledge`) and team notes used for cover ranking. No learned memory, no user skills, USD hardcoded, no timezone or fiscal year. |
| 7 | Channels and reach | 10 | 5 | 9 | Concourse: web, Slack, Teams, iMessage, email summaries. KoreFi: Telegram (owner, managers, staff bots, voice notes), WhatsApp, Twilio voice calls to non-repliers, `/mobile` voice assistant. |
| 8 | Restaurant domain depth | 10 | 3 | 9 | Concourse is generic finance (GL, ERP, banks); no POS, 3PD or staff. KoreFi: schedule generation with labor rules, sick-cover chain (`cover.ts`), auto ordering, labor leakage/forecast/overtime/payroll checks, P&L by channel with fees/commission/chargebacks, chargeback recovery, payout reconciliation. |
| 9 | Platform readiness (auth, roles, billing, audit) | 5 | 9 | 2 | Concourse: Clerk, roles/teams, grants per object, seats + credits, Stripe, notification controls, exportable audit logs. KoreFi: site gate only; the Mon' Cafe API is localhost-only with no auth, single hardcoded org, no roles/billing/audit log. |

### Totals

| | Concourse | KoreFi |
| --- | --- | --- |
| Standard weights (above) | **76** | **56** |
| Restaurant-owner weights (dims 7 and 8 at 20 each, others scaled to fit 100) | 61 | 61 |

Calculation, standard: Concourse = 9×15 + 9×15 + 9×15 + 7×10 + 8×10 + 8×10 + 5×10 + 3×10 + 9×5 = 760 / 10 = 76. KoreFi = 3×15 + 4×15 + 6×15 + 7×10 + 5×10 + 5×10 + 9×10 + 9×10 + 2×5 = 555 / 10 ≈ 56.

## Where KoreFi is ahead (keep)

- **It acts in the real world, not only reports:** it asks staff, calls non-repliers, gets manager approval by tapping in Telegram/WhatsApp. Concourse is read-mostly and "observation, not error".
- **Restaurant logic Concourse doesn't have:** labor rules, cover ranking by store/ride cost/reliability, ordering with stock checks, 3PD fees and chargebacks.
- **A more robust workflow engine:** retries, continue-on-failure, paused runs that resume, partial Test Step.

## Biggest gaps to close (in order of score impact)

1. **A real agent loop with tool calling, plus sub-agent threads** (dimension 1, +6 points possible). Replace the regex chat with an LLM that has tools (`get_sales`, `build_pnl`, `get_chargebacks`, run flow …). Let the main chat start a background thread with a written brief that reports back, the way the Concourse brief does.
2. **A per-figure audit log** (dimension 3). Every number in a reply or dashboard records `{value, step, inputs, formula}`, with an "Audit log" panel. Stop the LLM stating figures directly in voice/ask steps; template-fill them from code instead.
3. **A real data layer** (dimension 2). A store per org (Supabase/Postgres tables per org) for POS, 3PD and payroll uploads; CSV upload → table + schema description; SQL tools for the agent.
4. **Chat builds flows** (dimension 4). The agent asks 1–2 multiple-choice questions, then writes a draft flow with full per-node instructions, switched off until the owner turns it on. Add a timezone to schedules.
5. **Company context and memory** (dimension 6). Settings for timezone, currency and fiscal year injected into every prompt; memories learned from chat; owner-writable skills (the knowledge base is a good start).
6. **Multi-tenant auth, roles and credits** (dimension 9) before any real customer.
