---
name: shadcn-mvp3
description: Use shadcn/ui components (src/components/shadcn) inside the KoreFi owner workspace (MVP3 and Mon' Cafe) without breaking the Foundation design system. Use when adding or changing a button, field, select, dialog, menu, tabs, table, tooltip or skeleton in src/components/mvp3 or src/components/moncafe, or when asked whether shadcn has a component for something.
---

# shadcn/ui in the owner workspace

It replaced Astryx on 2026-12-15. Do not add `@astryxdesign/*` back.

## Where things are

| What | Where |
|---|---|
| shadcn components, adapted to KoreFi | `src/components/shadcn/` |
| Label + field, tooltip button, pick-one list, initials | `src/components/mvp3/controls.tsx` |
| shadcn colours → Foundation tokens | `@theme inline` block in `src/app/globals.css` |
| Workspace base text styles and text colours | `src/app/(mvp3)/(workspace)/workspace.css` |

## Rules

1. **Never move shadcn into `src/components/ui/`.** Its `button.tsx` and our `Button.tsx` are the same file on a Mac.
2. **Leave the P&L table alone.** `finance/PnlTable.tsx` and the `ReportTable` family are ours and are not to be rebuilt with shadcn.
3. `bg-primary` is the dark primary button. The brand orange is `var(--color-primary)`; no white text on it.
4. Shell (`Mvp3Sidebar`, the layout) stays ours. MVP1, MVP2 and `/admin` keep `components/ui/*`.
5. Owner screens are report-only. Don't add actions because a component makes it easy.

## Adding a component

`npx shadcn@latest add <name>`, then in the new file:

- import `cn` from `@/lib/utils` and run `npm uninstall cn` (theirs drops our text sizes);
- remove `dark:` classes; the tokens already switch;
- `rounded-md/lg/sm/full` → `rounded-medium/large/small/circle`, `font-semibold` → `font-medium`;
- give every `border` a colour (`border-border`); there is no global one;
- anything with a `Portal` needs `container={portalRoot()}`, or it shows light in dark mode.

Don't overwrite the existing files: Button (type="button" by default, `loading`), Dialog (focus return, `aria-modal`), Tabs (line style) and Switch have been changed.

In a dialog, don't put `autoFocus` on a field: the first field is focused anyway, and it breaks returning focus.

## Check

`npx tsc --noEmit`, eslint on the files you changed, then the page in light and dark.
