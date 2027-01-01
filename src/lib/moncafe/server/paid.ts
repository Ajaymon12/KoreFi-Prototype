// What the paid models share: is there a key, did our own page ask, and a daily limit. Server only.
export const openaiKey = () => process.env.OPENAI_API_KEY?.trim() ?? "";
export const claudeKey = () => process.env.ANTHROPIC_API_KEY?.trim() ?? "";

/** Another website open in the same browser could post here too, and on a developer's computer there's no sign-in to stop it. */
export function fromOurPage(req: Request): boolean {
  try {
    return new URL(req.headers.get("origin") ?? "").host === req.headers.get("host");
  } catch {
    return false;
  }
}

/** So much a day, for each running copy of the server: a guard against runaway use. The firm limit is the budget set at the provider. */
export function dailyLimit(most: number): (amount: number) => boolean {
  let day = "";
  let used = 0;
  return (amount) => {
    const today = new Date().toISOString().slice(0, 10);
    if (day !== today) [day, used] = [today, 0];
    if (used + amount > most) return false;
    used += amount;
    return true;
  };
}
