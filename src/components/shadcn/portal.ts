/** Where popups render: inside the app's themed frame (shell/ThemeShell), because dark mode is a class on that
 *  element and not on <html>. In <body> they would always come out light. */
export const portalRoot = () =>
  typeof document === "undefined" ? undefined : document.querySelector<HTMLElement>("[data-product]") ?? undefined
