# Concourse — product teardown

Source: live walk-through of app.concourse.co/chat on 2026-12-09 (Max trial workspace), plus the app's own API responses. We uploaded a synthetic restaurant ledger (4,788 lines, 3 locations, 2025), asked for a monthly P&L, then asked for a monthly workflow. Shareable doc version: https://claude.ai/artifact/7JnoYEwFiU3AofzAbi9LtM

Comparison with KoreFi and the score: [concourse-vs-korefi.md](concourse-vs-korefi.md).

## What it is

An AI finance agent for finance and FP&A teams. There is one chat at the centre; every other module holds what the chat produced. Every empty list says "Ask the chat to build one".

- Pricing: per seat (Max = $200 per seat a month after the trial) plus AI credits (7,500 per person per cycle; when they run out, AI stops for that person; bought credits never expire).
- Stack we saw: REST `/api/v1/company/<id>/…` and `/api/v1/me/…`, Clerk auth, Datadog RUM and session replay, Stripe billing, S3, React Flow canvas.
- Model: the audit log shows `anthropic:claude-opus-5-5`; model routing is labelled "Concourse routes".

## Modules

| Module | What it is | Key behaviour |
| --- | --- | --- |
| Home | Greeting + prompt + **task feed** | Cards have Start / Dismiss / "Ask about this"; "All caught up" when empty; `me/tasks` API |
| Threads | Every thread "you or your agent started" | Browser-style tabs; the agent starts child threads itself |
| Workflows | Saved agent jobs | Built from chat only; graph canvas; schedule; per-step approvals |
| Artifacts | Outputs (HTML pages) | Versioned, shareable, opened beside their thread |
| Connectors | ~100 sources + Communication tab | Shareable / Always shared / Always private; custom MCP by URL; CSV upload into Snowflake |
| Context | Memories + Skills | "Dreaming": every night it reads the day's chats and updates memory; skills are `SKILL.md` packages |
| Settings | General, Members (Roles, Teams), Billing, Usage, Notifications | Fiscal year, home currency and timezone apply to "every answer"; working hours; max 2 messages a day per channel |

## Orchestration: main agent → sub-agents

- One persistent main chat per user ("Your agent"). The Home prompt posts into it.
- The main agent **does not do heavy work**. It writes a brief, starts a sub-thread, tells the user, and goes back to the conversation (onboarding questions).
- The sub-agent works in its own visible thread and calls `report_to_main_chat` when done (or earlier, if something changes the plan).
- Messages are sent with `POST …/chat/<id>/message`, which returns 202. The client then polls the chat and `chat/events`, so runs are background jobs.

Brief the main agent wrote for the P&L sub-agent (summarised):
1. Source + tool: "credential 1351, queried with get_data_from_snowflake".
2. "Resolve the table with list_tables / get_table_schema before querying; do not guess columns."
3. "Load the internal data-analysis skill first."
4. Company facts: fiscal year starts January, USD.
5. Accounting rules: standard P&L order, check debits/credits and the sign convention, state assumed classifications.
6. Checks: month-over-month swings, gaps, wrong-side postings, negatives, duplicates, outliers by location.
7. Tone: "observations with the supporting figures, not confirmed errors".
8. "Compute all figures with code. Publish the artifact and report back."

Onboarding brief (Inbox research): call `list_source_tools` first, read-only, save a first pass with `save_source_profile` within about a minute, then go deeper, and report early if the user's role becomes clear.

## Tool chain for one request (from the audit log)

| # | Tool | Purpose |
| --- | --- | --- |
| 1 | list_tables | find the table |
| 2 | get_table_schema | columns + the description generated at upload |
| 3 | read_workspace_file | `skills/concourse-local-data-analysis/references/calculations.md` |
| 4, 5, 7 | get_data_from_snowflake | SQL: monthly totals (324 rows), data-quality counts, all 4,788 lines |
| 6, 8, 9, 11 | execute_code_in_sandbox | sign checks, P&L, anomalies, page content |
| 10 | create_artifact | HTML page |
| 12 | preview_artifact | render check |
| 13 | replace_in_artifact_draft | self-edit ("softening the payroll observation wording") |
| 14 | publish_artifact | version 1 |
| 15 | report_to_main_chat | hand back to the main thread |

Timing: 14 s for the main agent to hand off; 2 min 21 s for the sub-agent to publish.

## Audit log (`audit_log/v1`)

- Header: asked_by, data_read (read-only), changed_in_concourse (artifact + version), changed_in_source_systems, skills_used (with version hash), models_used, model_routing.
- Figures: each number is a record `{label, value, display, class: source|derived, step, inputs, formula}`. Our run: 37 figures (13 from a query, 24 calculated, 0 not found). UI: "Every figure traces to a data source."
- Steps: tool name, kind (query/code/write/other), row_count, figures_supplied, detail (SQL/code), retries. The log can be exported.

## Data layer

- An uploaded CSV becomes a Snowflake table: `COMPUTE_WH` / `COMPANY_<id>_DB` / `PUBLIC` / `SAMPLE_GL_2025`, one database per customer, about 1 min to process. A column description is generated at upload.
- Connector `auth_kind`: `nango` (NetSuite, Sage, Stripe, Bill, HubSpot, Salesforce, Ramp, Adaptive, Dropbox, Shopify), `plaid` (banks), `redirect_oauth` (QuickBooks, Xero, Fabric), `form` (Snowflake, Redshift, Power BI, Rillet, Campfire, Pigment, Sequence, email inbox), `setup_page` (Drive, SharePoint), `sales` (BigQuery, Databricks, Postgres, SQL Server), `bot_oauth` (Slack, Teams), `file_upload` (CSV). MCP connectors sit on top of these.
- A credential holds: source, type, institution, is_live, skip_sync, last_synced_at, full_sync_completed, grants, skill_ids.

## Artifacts

`type: html`, versioned (`/artifact/<id>/version/<n>`), stored in S3 with a PNG preview snapshot, rendered in `concourseusercontent.co/v1/runner.html` in a sandboxed iframe (scripts only). Actions: Share, History, Move to another thread, Pin, Delete. The numbers are fixed into the page when it is built; a workflow refreshes the page.

## Workflows

- Created from chat (`created_via: chat`); the agent first asked 2 multiple-choice questions in a card (with Skip and Review).
- Data model: `nodes` + `edges` (React Flow). Node types seen: `trigger` (manual/schedule), `data` ("Process data", with `warehouse_table_ids` + long `instructions`), `artifact` (`artifact_id`, "update in place, keep layout").
- Schedule: `{zone, cadence: month, every: 1, starting_at, is_enabled}`; status `draft`.
- Per-node settings: Test node, data access toggles (integrations / warehouses / file stores / static media / personal), write approvals with an approver, "If a write fails: continue workflow".
- Header actions: Edit schedule, Runs, Run workflow, Move.

## Skills and memory

- Skill = `SKILL.md` (name, "when should Concourse use this skill", instructions) + a file tree. A package upload accepts md/csv/json/yaml/pdf/xlsx/zip and more. Called with `/` in chat.
- Memories are learned from chat; "Dreaming" runs every night and updates memory.

## Accuracy check

We planted a 40% jump in September delivery commissions across all locations. It shows in the table, but the flags missed it ("no location stands out"). Every figure it did report matched our data.

## Left in the Concourse account from testing

Table `sample_gl_2025` (synthetic), artifact "2025 monthly P&L by location", draft workflow "Monthly P&L by location refresh" (off), threads "Your agent" / "Inbox research" / "2025 monthly P&L by location".
