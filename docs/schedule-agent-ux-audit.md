# UX audit: Schedule agent 2 (`/agent?id=schedule-2`)

Date: 2026-12-09. Method: read the code behind the three tabs (`MonCafeAgent` → `FlowOverview` for Overview/Runs, `FlowBuilder` for Workflow, `AgentHeader`) and compared it with the Concourse workflow screens in [concourse-teardown.md](concourse-teardown.md).

## Fixed in this pass

**The header changed between tabs.** Overview showed *Edit workflow* + *Run now*. Workflow showed *Versions* + *Test run* + *Publish*, and its status badge said "Changes not live", which Overview never did. *Run now* and *Test run* were the same action: both run the draft through the same API. Now every tab shows one bar (`builder/AgentActions.tsx`):

`status · Runs on its own · Versions · Run now · Publish`

- *Edit workflow* is gone, because the Workflow tab already does that.
- *Run now*'s tooltip says it runs your latest edits when they aren't published yet.
- Publish works from Overview too, with the approval dialog from builder #9.
- The "Runs on its own" switch stays in place and is greyed out until the agent is published.

## Issues on the page

| # | Where | Issue | Suggested fix | Size |
| --- | --- | --- | --- | --- |
| 1 | Overview, setup line | "Reads Google Sheets and KoreFi reports · Messages you on Telegram" undersells it. This agent messages **staff** on Telegram, calls them by phone and chases cover. The owner can't see who it reaches. | Build the line from `accessSummary` (lib/moncafe/access): what it reads, who it sends to, what it updates. | S |
| 2 | Overview, totals | "Worked %" counts runs still waiting as failures. Schedule agent 2 waits for staff replies for days, so the figure looks bad while nothing is wrong. | Leave out running and paused runs, or show "Waiting: 1". | S |
| 3 | Overview | No **next run** time ("Next: Thu 8:00 AM, Chicago time"). Concourse puts the schedule in the header. | Add it to the totals row, worked out the way the scheduler does (`dueAt`/`lastDue`). | S |
| 4 | Overview / header | To change *when* it runs you have to open the canvas, open the trigger step and edit fields. Concourse has **Edit schedule** in the header. | An "Edit schedule" popover (day, time, time zone) that saves to the draft, then Publish. | S |
| 5 | Overview, latest runs | A paused run says "Waiting at 'Wait for staff replies'" but not **who** hasn't answered or until when. You have to open the run to find out. | Show "Waiting on Nora, Leo · gives up Fri 8 AM" on the run row. | M |
| 6 | Runs tab | No filter by result (worked / stopped / waiting) or by how it started, and no export. Concourse's audit log exports. | Filter chips + "Download run log" (CSV/JSON of steps and figures). | M |
| 7 | Run detail | Figure trace is per step only. There's no run-level summary like Concourse's "37 figures: 13 from data, 24 calculated, 0 not found". | Add a "Checked figures" line at the top of each run, using `traceFigures`. | S |
| 8 | Workflow, after the steps | The follow-up messages (heads-up, checklist, late arrival ladder…) are drawn as fixed boxes. They can't be opened, edited or switched off, and they don't say whether they're live. | Show each box's on/off from Settings, linked to where it's set. | M |
| 9 | Whole page | Failure alerts go to the owner's Telegram, but the page never says so, and there's no limit setting. Concourse has notification settings (at most 2 messages a day per channel). | "If it fails: tells you on Telegram" in the setup line; a quiet-hours / limit setting later. | S |
| 10 | Whole page | No "Ask about this agent / this run" into chat. Concourse lets you ask about any card or run and change workflows from chat. | "Ask KoreFi" on a run row: opens the chat with the run attached. The chat can already change the schedule (`change_flow_schedule`). | M |
| 11 | Overview | The Staff schedule dashboard it keeps up to date is one small link in the setup line. | Show a dashboard preview card ("Updated 2 h ago · Open"). | S |

## Missing compared with Concourse

| Concourse has | KoreFi (this page) | Gap |
| --- | --- | --- |
| Same header actions on every view (Edit schedule, Runs, Run workflow, Move) | Fixed now; no Edit schedule yet | #4 |
| Per-node **data access toggles** (integrations, warehouses, files…) | Each step *shows* what it reads (#9 of the builder), but the owner can't turn access off | Add toggles to AI Agent steps (limit which tools it can use) |
| **Write approvals with a named approver**, per node | The owner approves sending steps once, at Publish; "Ask a manager" asks during a run | Let a step name its approver (owner / a manager) |
| Exportable **audit log** per run (data read, what changed, models used, figures) | Figure trace per step; models are not shown | #6, #7, plus "model used" per AI step |
| Outputs **versioned and shareable** (artifacts with history, share link) | The dashboard is overwritten each run; no share link | Improvement plan P2-9 |
| **Background threads**: each job has its own thread you can open and ask in | Runs are listed; no conversation attached | Improvement plan P1-3, #10 |
| **Company settings in every answer** (currency, fiscal year, time zone) | Time zone done; currency, week start and outlets not yet | Next item: company settings |
| Credits / usage per person | Not shown | Later, with multi-tenant (P3-10) |

KoreFi is ahead on: real staff channels (Telegram, WhatsApp, phone), the plain-English "How it works", the canvas with run results drawn on it, and approvals during a run (Ask a manager).

## Suggested order

1. ~~Quick fixes: #1, #2, #3, #9, #11~~ DONE 2026-12-09: the setup line now reads from `accessSummary`/`reachLine`; Worked % leaves out running and waiting runs ("N still going"); there's a Next run total (`nextDue` in lib/moncafe/time, shared with the scheduler's `lastDue`); a "Tells you on Telegram if a run fails" line; and a dashboard card beside Latest runs.
2. Edit schedule popover (#4) and the run-level figure summary (#7).
3. Waiting-on-whom on run rows (#5), Runs filters and export (#6).
4. Ask KoreFi from a run (#10) together with saved chats (P1-3).

## Canvas nodes: KoreFi vs Concourse (2026-12-09)

Concourse nodes are goal-level (our P&L workflow was 3 nodes: trigger → "Process data" with long written instructions → "Refresh page"), with a description, data-access toggles, a named write approver and "if a write fails" per node. KoreFi nodes were single actions (Schedule agent 2 = 11 steps + ~15 fixed follow-up boxes), richer once run (each card shows its last output) but with no purpose line, view-only access, one approval at Publish, positions saved per browser, and follow-ups that couldn't be switched.

Built the same day:
1. **Purpose line**: `description` on every step (shown on its card, editable in the step panel); templates carry them, and flows made before fall back to their template's (`withTemplateNotes`, display only).
2. **Positions saved with the agent**: `state.layout` via `PUT /flows/:id { layout }`, not localStorage.
3. **Follow-up switches**: each follow-up box the owner can do without has a switch (Settings `followUps`, `FOLLOW_UPS` in lib/moncafe/knowledge); the server drops those jobs (`runJob` in server/cover) and staff answers. Cover, swaps and days off stay on.
4. **Approver and data toggles per step**: sending steps can "Each time, ask first: you / a manager" (input `_approve_by`); the run asks Send / Skip on Telegram and waits up to 4 hours, then doesn't send (engine `askToSend`, StepRun `gate`). AI Agent steps switch Sales / Labor / Settings on or off ("sales,base").
5. **Stages**: steps that share a `group` in a row fold into one card (number range, steps, status) that opens on click; a "Fold" chip closes it. Schedule agent 2 opens as 5 cards: trigger, Get staff & shifts, Build the schedule, Send to the manager, Invite staff & chase replies.
6. **Chat writes full flows**: `draft_flow` takes `steps` (AI Agent jobs + Telegram / WhatsApp messages, with descriptions, stages and approvers) or `from_template` (copy a ready-made agent on its own schedule), saved off.
