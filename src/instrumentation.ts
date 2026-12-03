// Runs once when the Next server starts. Starts the Mon' Cafe automation engine (lib/moncafe/server/scheduler)
// on the Node runtime, and only when Supabase is configured, so the static GitHub Pages build is unaffected.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.GITHUB_PAGES === "true") return;
  const { startEngine } = await import("./lib/moncafe/server/scheduler");
  startEngine();
}
