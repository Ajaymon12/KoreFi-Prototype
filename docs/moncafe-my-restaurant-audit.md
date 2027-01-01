# Mon' Cafe → My restaurant: UI audit (14 Dec 2026)

Method: the `ui-taste` skill's audit playbook (read-only). Nothing in the app was changed or saved.

## Verdict

The page is clean, consistent and readable. Its weak point is trust: it says agents work from what's written here, but some of it is ignored without telling the owner. No P0 (nothing blocks a task or lost data in what was tested).

## Findings

**P1: materially hurts use. P2: friction with a workaround. P3: polish.**

### P1

1. **The Menu note doesn't drive the Inventory agent.** The section says "Used by the Inventory agent", but the agent splits sales across a fixed 28-item list in `src/lib/moncafe/menu.ts`. Editing Menu changes what AI answers know, not the order. *Fix:* build from the note, or show the sales menu read-only and say where it comes from.
2. **A badly typed line is dropped and the page still says "Saved".** Stock items and Suppliers are read as `Name: a, b, c`. A line with no colon is skipped (`src/lib/moncafe/inventory.ts`); the server only checks length. The edit box shows no format. *Fix:* give an example under the box and, after save, list the lines that weren't understood. Structured rows would be better for stock items.
3. **The saved data has gaps the page doesn't point out.**
   - 14 of the 28 sold items use no stock, including breakfast burrito, turkey pesto panini, caprese sandwich, chicken club and pain au chocolat.
   - Avocados are under "Produce", which has no supplier line, so next-day delivery is assumed.
   - No manager works Sunday (Elena Mon–Fri, Marcus Tue–Sat) though all 10 outlets open weekends.

   *Fix:* flag each gap on its row. The parser already finds the first two during a run.

### P2

4. **"Order list" looks live but the Inventory agent doesn't read it.** Only the older Auto ordering code does. It names cream, decaf, sourdough and ciabatta, which aren't stock items. *Fix:* remove the row, or merge it into Stock items.
5. **Ten identical outlet rows.** All show the same hours, and changing them all takes ten edits. *Fix:* one default for hours, with outlets listed only where they differ.
6. **No way to add or remove an outlet or manager.** The server keeps the same set (`knowledge/route.api.ts`).
7. **Unsaved drafts are lost silently on leaving the page.** Switching sections keeps them; there is no warning on navigating away or reloading (from code).

### P3

8. Escape doesn't close an open edit form; Cancel is the only way (tested).
9. Hours fields show no expected format until a save is rejected.
10. Notes stop at 3,000 characters with no counter, so a long paste is cut (from code).
11. Content shifts a few pixels sideways between short and long sections (the scrollbar appearing).
12. Repeated label: the "Menu" heading sits above a row also called "Menu".

## Keep

- One row pattern and pencil-to-edit across all five sections.
- Each section says which agents use it.
- Costs warns that saving re-runs the Daily P&L and sends it.
- Private team notes are clearly marked as never shown to staff.
- Text contrast is 9.29:1 or better on the text sampled; heading order is correct; drafts survive section switches.

## Suggested order

2 → 1 → 3 → 4, then the rest.

## Not tested

Saving (it writes real data and can message the owner), so error and success states come from code. Also: screen reader, full keyboard pass, performance. Mobile is out of scope. The app has no dark theme in scope.
