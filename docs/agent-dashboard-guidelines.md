# Agent dashboard guidelines

How to build the dashboard an agent keeps up to date, using the components KoreFi already has. For anyone adding one, people and coding agents alike. Examples to copy: Staff schedule (`src/components/moncafe/ScheduleDashboard.tsx`) and Daily P&L (`DailyPnlDashboard.tsx`).

## Who does what

| | Does | Doesn't |
|---|---|---|
| **The agent's run** | Works out the figures and writes a note of up to two lines | Choose the layout, colours or components |
| **The dashboard page** | Draws those figures with the parts below | Ask AI for a number |
| **AI insights** (`server/insights.ts`) | Puts the facts the code found in order, most useful first. The workflow's Find Insights step does this once for the dashboard and Telegram | Write them. It once changed "often short on Fridays" to "Friday shift to fill" |

This keeps the page the same every week. Only the data changes.

## Page order

Leave out any part that has nothing to say.

1. **Title and period.** "Staff schedule", then "Week of Dec 7–13 · built 12 min ago".
2. **Agent's note.** Only if its figures can't change after the run.
3. **Three or four figures.** Put the one that may need attention first.
4. **What needs attention.** Name each item: who, where and when. Show up to five, then "3 more". Hide the section when there are none.
5. **The full picture.** One table. If there are many outlets, start with all of them, and let the reader pick some.
6. **One line on where the figures come from,** with a link to change them.

## Two layouts

- **Report page:** for many outlets and a wide table. It's the P&L page's layout: a filter bar, three cards in a grey tray, then a full-width grid table. Copy `ScheduleDashboard.tsx`. The parts are in `finance/reportParts`, and `pnl-table-pattern.md` explains the table.
- **Summary page:** for a few figures and short lists. Copy `DailyPnlDashboard.tsx`.

On a report page, what needs attention goes in the first card, and the title sits in `PageHeader` without a period, because the week is in the filter bar.

## Which component to use

For a report page:

| To show | Use | From |
|---|---|---|
| The title, schedule and pin | `PageHeader` | `shell/PageHeader` |
| Search | `SearchBox` | `finance/reportParts` |
| Choosing cities and outlets | `OutletFilters` inside `OutletUniverse` | `mvp2/OutletFilters` |
| The three cards | `CardTray`, with `reportCard` for the text styles and `BarRow` for lists | `finance/reportParts` |
| The table | `gridTable`, `SectionRow`, `LineName`, `TreeGuide` and the row and cell classes | `finance/reportParts` |

For a summary page, and for both where it fits:

| To show | Use | From |
|---|---|---|
| The page, its title, schedule and pin | `DashboardFrame` | `mvp3/dashboardParts` |
| The agent's note | `AgentNote` | `mvp3/dashboardParts` |
| Three or four figures | `StatTiles` | `mvp3/pageParts` |
| A titled part of the page | `Section` | `mvp3/pageParts` |
| A short list | A `ul` with the `card` class and a line between rows | `mvp3/pageParts` |
| Rows and columns | Astryx `Table` inside `TableCard`, with the first column pinned | `mvp3/dashboardParts` |
| Sales by outlet | `OutletBars` | `mvp3/pageParts` |
| Choosing a week | Astryx `Selector`, in the filter bar | `@astryxdesign/core` |
| Making a change | Astryx `Dialog`, as in `ScheduleDialogs.tsx` | `@astryxdesign/core` |
| Asking in chat | `AgentChatButton`, in the frame's `actions` | `mvp3/AgentChatButton` |
| Loading | Astryx `Skeleton` | `@astryxdesign/core` |
| No data yet, or an error | `Note`: what's missing and when it will show | `mvp3/pageParts` |

If nothing fits, check Astryx first (`npx @astryxdesign/cli component --list`). Add a new shared part only when a second dashboard needs it.

## Rules

- **Actions only where the agent already does them.** The Staff schedule can ask someone to cover because the agent does that in Telegram, and both use the same code. Everything else is report only: KoreFi's team handles chargebacks and payouts.
- **Say who gets a message before it's sent.** Nothing is sent until a button is pressed, in the dashboard or in chat.
- **Filters change the whole page,** including the figures at the top. Put them in one row under the title.
- **Chat changes the same view.** "Show only Hyde Park and Oak Park" sets the dashboard's own filters.
- **Never contradict the live data.** The Staff schedule has no agent's note because replies change it after the run. The note said "All shifts are fully staffed" while two people couldn't work.
- **Colour means status.** Red needs attention and green is settled. Always add words, such as "Can't work". Everything else stays neutral.
- **Mark the exceptions.** A normal day shows "6". A day with someone missing shows "5 of 6".
- **Give each figure something to compare with,** such as a target, a total or last week.
- **Use the same word everywhere.** If the figure says "Need someone", so does the section.
- **No emoji on the page.** They're for Telegram, and `AgentNote` removes them.
- **Check it on a phone.** Tables scroll sideways with the first column pinned. Filters and cards stay put.

## Adding a dashboard

1. Add it to the Update Dashboard step's options in `src/lib/moncafe/pieces.ts`. The id becomes `dash-<value>`.
2. List it in `src/components/mvp3/AgentsProvider.tsx`, so it can be pinned.
3. Build the page from the parts above, and open it from `src/components/mvp3/DashboardPage.tsx`.
4. Look at it with real data, no data, an error, and on a phone.

Pinning, schedules and changes made in chat are covered in `mvp3-pinned-dashboards.md`.

## Where the schedule's layout came from

- [7shifts](https://mobbin.com/screens/ed89e2d3-07fd-4134-af83-5f8d3e6781db?utm_source=claude&utm_medium=ai-assistant&utm_source_platform=mcp): problems counted at the top, people down the side, days across.
- [Deputy](https://mobbin.com/screens/d653e9fc-79e5-4a3f-90e6-1e2b6a22adf5?utm_source=claude&utm_medium=ai-assistant&utm_source_platform=mcp): one schedule that switches between all locations and one.
- [Square](https://mobbin.com/screens/61e61ca9-6de7-4bde-8ac6-ead10874ed98?utm_source=claude&utm_medium=ai-assistant&utm_source_platform=mcp): open shifts in the first row.
- [Fresha](https://mobbin.com/screens/8e09d54c-693e-4aeb-b7e7-15a9aaa29a08?utm_source=claude&utm_medium=ai-assistant&utm_source_platform=mcp): quiet, tinted shift blocks.
