import * as React from "react"

/** Sends focus back to whatever opened a dialog. Radix only does this for its own Trigger, and ours are opened from
 *  ordinary buttons and menu items. Don't put autoFocus on a field inside: it moves focus before this can look. */
export function useReturnFocus() {
  const opener = React.useRef<HTMLElement | null>(null)
  return {
    onOpenAutoFocus: () => {
      const el = document.activeElement as HTMLElement | null
      // A menu item is gone once its menu closes, so go back to the button that opened the menu.
      const menu = el?.closest('[role="menu"]')?.getAttribute("aria-labelledby")
      opener.current = menu ? document.getElementById(menu) : el
    },
    onCloseAutoFocus: () => opener.current?.focus(),
  }
}
