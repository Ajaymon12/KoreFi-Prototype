// While staff count, the numbers so far go to the Google Sheet a moment behind the phone. Only ever a help: a write that
// fails is made up by the next one, or when the count is over, and nothing here holds up the call.
import { settled, type CountCallReply } from "@/lib/moncafe/countCall";

type Result = "updated" | "failed" | "off";

/** `live`: still counting. `sheet`: the count is over. */
export async function postCount(state: string, only: "live" | "sheet"): Promise<Result> {
  const body = new FormData();
  body.set("state", state);
  body.set("only", only);
  const res = await fetch("/api/moncafe/stock", { method: "POST", body, signal: AbortSignal.timeout(20_000) });
  return res.ok ? ((await res.json()) as { sheet: Result }).sheet : "failed";
}

/** One write at a time, `gap` after a number: what's said close together goes in one. */
export function liveSheet(post: (state: string) => Promise<Result> = (state) => postCount(state, "live"), gap = 1_200) {
  let next = "";
  let seen = "";
  let off = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | null = null;
  const plan = () => {
    if (!timer && !running && next) timer = setTimeout(write, gap);
  };
  const write = () => {
    timer = undefined;
    const state = next;
    next = "";
    running = post(state)
      .then((r) => void (off = r === "off"), () => {})
      .then(() => {
        running = null;
        plan();
      });
  };
  return {
    /** The count as it is now. Only written when a number changed. */
    note(r: Pick<CountCallReply, "state" | "items">) {
      const numbers = JSON.stringify(r.items.map((i) => [i.key, i.count, i.na]));
      if (off || numbers === seen) return;
      seen = numbers;
      // Nothing counted yet: the last count stays in the sheet until there's a number.
      if (!r.items.some(settled)) return;
      next = r.state;
      plan();
    },
    /** Before anything else writes the sheet: drops what's waiting, and resolves when a write on its way has landed, so it can't land on top. */
    async stop() {
      next = "";
      clearTimeout(timer);
      timer = undefined;
      await running;
    },
  };
}
