# The data grid: structure and rules

A spreadsheet-like table for **lists of records**: orders, chargebacks, stock items. Owners can read it, select cells, and take the figures into Excel.

- Design: Figma **Korefi – Agents** › New Designs › Components › the "Data grid" blocks
  <https://www.figma.com/design/lLKhXbiNfFTu8fncJYaycH/Korefi---Agents?node-id=786-3207>
- Reference: the Mercury Books transactions table, measured on 2026-12-21
- Code: `src/components/ui/DataGrid.tsx`. First used on **Payout check** (`src/components/moncafe/PayoutDashboard.tsx`, "Orders to check")

---

## 1. Which table to use

| The rows are | Use | Examples |
|---|---|---|
| Records, one per row | **Data grid** (this doc) | Payout check orders, chargeback transactions, inventory items |
| Lines of a report that add up | **Report table** (`pnl-table-pattern.md`) | P&L, labor, schedule |
| A few short items inside a card | **Small grid**: same header, lines and 40px rows, edge to edge in the card. No row numbers, selection or Excel | Latest runs |
| Things to open, not data to check | **Data grid** without row numbers, selection or totals | Dashboards, list view |

Do not move the P&L, labor or schedule tables to the data grid. The Breakdown table on Home is also a report table: in Figma it shares the grid's header, lines and row height, but it has no sorting or selection.

## 2. Structure

```
[ Search ] [ Filters ]                                  [ Download Excel ]
┌────┬──────────┬────────┬─────────┬────────┬─────────────┬───┐
│ ☐  │ Order ID⇅│ App   ⇅│ Date  ↓ │ What… ⇅│ Order value⇅│   │  header, 36
├────┼──────────┼────────┼─────────┼────────┼─────────────┼───┤
│ 1  │ DD-48213 │ ◗ Door…│ Dec 12  │ (tag)  │      $38.40 │ › │  row, 40
├────┴──────────┴────────┴─────────┴────────┼─────────────┼───┤
│ 8 orders                                  │     $238.05 │   │  totals, 40
└───────────────────────────────────────────┴─────────────┴───┘
        ( 6 cells selected · Sum · Average · Copy · Download Excel · × )
```

1. **Toolbar:** search, filters, and Download Excel on the right.
2. **Header row:** the select-all box, then one cell per column.
3. **Rows:** row number, the record's ID, its details, its figures, then the chevron.
4. **Totals row:** the number of records and the sum of each money column. It follows the filters.
5. **Selection bar:** only while something is selected.

**Column order:** ID, where (app, outlet), when, what happened, figures, open.

## 3. Sizes

| Part | Value |
|---|---|
| Header height | 36 |
| Row and totals height | 40 |
| Cell side padding | 12 |
| Gap between icon and text | 6 |
| Row number column | 40 |
| Open column | 32 |
| Grid corner radius | 12 |
| Lines | 1px `Glass/Border`, right and bottom of each cell |

Starting widths: ID 132, app 116, outlet 132, date 92, tag 196, money 112 to 130. A header must fit without being cut off at the starting width. When there is room to spare, the longest text column takes it.

## 4. Cell types

Choose the type by what the value **is**.

| Type | Looks like | Aligned | In Excel |
|---|---|---|---|
| Text | Body/Medium | Left | Text |
| Order ID | Underlined, opens the delivery app (its portal home, until the reports carry a link to the order) | Left | Text, so leading zeros stay |
| App | The app's 16px logo (`public/dashboard/`) and its name | Left | Text |
| Date | "Dec 12". Add the year if it isn't this year | Left | A real date |
| Figure | "$38.40", always with cents | Right | A real number with money format |
| Count | "12" | Right | A real number |
| Source | Small file icon and grey text: "DoorDash report", "POS" | Left | Text |
| Tag | Grey pill, 12px | Left | Text |

Date uses the Text cell in Figma. Count uses the Figure cell.

**Values**
- No value: an en dash (–) on screen and an **empty cell** in Excel. Never show $0.00 for a missing figure, because zero is a real answer: an app that reported the order and paid nothing shows $0.00.
- Money out: a minus sign, "−$12.40". No brackets.
- No red or green figures. If a row needs attention, the tag says why.
- One line per cell, cut off with "…". The full text shows on hover and in the detail panel.

## 5. States

| State | Look |
|---|---|
| Row hover | `Glass/Page` across the row; the row number becomes a checkbox |
| Cell hover | A 24px copy button: on the right, or on the left for figures |
| Selected cell | 1.5px `Brand/Primary` outline on `Glass/Cell selected` |
| Selected range | `Glass/Cell selected` in every cell and one outline around the block |
| Ticked row | Dark checkbox, `Glass/Cell selected` across the row |
| Row open in the panel | `Glass/Cell selected` across the row, dark chevron |
| Sorted column | Dark label and one orange arrow |
| Loading | Header stays, grey bars in the rows |
| Empty | Header stays, a short message in place of the rows |

`Glass/Cell selected` is `#F76808` at 8% in light and 18% in dark.

There is **no editing state**. Owner screens are report-only.

## 6. Behaviour

**Sort.** The first click sorts down, the second up, the third goes back to the starting order. One column at a time. Rows with no value always go last.

**Pinned.** The header stays on top. The row number and ID column stay on the left, the open arrow on the right. A soft shadow shows when something is scrolled underneath.

**Select.** Click a cell. Drag or Shift-click for a range. Tick row numbers for whole rows. Cells and whole rows are never selected together: starting one clears the other.

**Open.** The chevron opens the details in a panel on the right. The list stays visible and keeps its scroll position. Clicking a cell selects it and does not open the row.

**Selection bar.** For rows: how many, and their total value. For cells: how many, with the sum and average when they are all figures of the same kind. Blank cells are left out of the average. The actions are Copy, Download Excel and close.

**Keyboard**

| Keys | Does |
|---|---|
| Arrows | Move between cells |
| Shift + arrows | Grow the selection |
| ⌘/Ctrl + arrows | Jump to the edge |
| ⌘/Ctrl + C | Copy |
| Shift + Space | Tick the row |
| Enter | Open the row |
| Esc | Close the panel, then clear the selection |

Tab moves **out** of the grid, so keyboard users don't get stuck in it.

**Phone.** The grid scrolls sideways with the ID pinned. Tapping a row opens it. No range selection.

**Screen readers.** Use `role="grid"` with `aria-rowcount`, `aria-sort` and `aria-selected`. Say "3 orders selected" when the selection changes.

## 7. Excel

**Copy**
- Copies tab-separated text and an HTML table together, so it pastes as separate cells in Excel and Google Sheets.
- Copying whole rows includes the header names. Copying a range of cells does not.
- Figures are copied as plain numbers (`38.4`, `-12.4`), dates as `2026-12-12`.

**Download (.xlsx)**
- Has the rows, columns and order on screen, with the search and filters applied.
- From the selection bar, it has only the ticked rows or the selected cells, with their headers.
- Real dates and real money, not text. Header in bold and frozen, filters on, columns wide enough to read.
- The totals are not included, so sorting and filtering in Excel stays clean.
- File name: restaurant, list, dates. For example `mon-cafe-payout-check-orders-2026-12-07-to-2026-12-13.xlsx`.
- Text that starts with `=`, `+`, `-` or `@` is always saved as text, so it can't run as a formula. In copied text, put an apostrophe in front.
- Text cells are copied marked as text, so Excel doesn't turn an order ID like `12E45` into a number.

**Not included yet:** opening an uploaded Excel file in the grid, pasting in, and CSV.

## 8. Where it goes next

1. ~~`DataGrid` and real dates, money and filters in `src/lib/xlsx.ts`~~ Built 2026-12-21.
2. ~~**Payout check**~~ Built 2026-12-21. The rows come from `/api/moncafe/payouts/orders?week=`, for the week the dashboard shows.
3. **Chargeback transactions:** replace its `ReportTable` and its own download code. This list stays in the app and is never emailed.
4. **Inventory:** the count and order list.

Fast scrolling for very long lists can wait until a list passes about 500 rows.

## 9. Checklist for a new grid

- [ ] The rows are records, not report lines
- [ ] The first column identifies the record and is pinned
- [ ] Every column has a type and a raw value
- [ ] Headers fit at the starting width
- [ ] Missing figures show "–", not $0.00
- [ ] Loading and empty states are in place
- [ ] The totals match the rows on screen
- [ ] A copied range pastes into Excel and Google Sheets as separate cells
- [ ] The download opens with real dates and money
- [ ] Nothing in the grid changes data
