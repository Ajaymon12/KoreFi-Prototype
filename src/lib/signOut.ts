/** Ends the real session, then opens the real sign-in. The static demo has no server, so it goes to its mock login. */
export async function signOut() {
  const res = await fetch("/api/access", { method: "DELETE" }).catch(() => null);
  window.location.assign(res?.ok ? "/access" : "/login");
}
