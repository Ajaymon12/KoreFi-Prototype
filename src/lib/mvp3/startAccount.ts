/** Where the browser keeps which restaurant account is open (AccountSwitcher). */
export const ACCOUNT_KEY = "korefi.mvp3.account";

/** Someone invited to Mon' Cafe opens it when they sign in, not one of the sample restaurants. */
export function startAtMonCafe() {
  try {
    window.localStorage.setItem(ACCOUNT_KEY, "moncafe");
  } catch {
    // Storage blocked: they can still pick it in the switcher.
  }
}
