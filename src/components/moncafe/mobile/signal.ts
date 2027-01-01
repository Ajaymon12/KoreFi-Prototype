// Calls where the signal comes and goes, like a walk-in fridge: what's said waits on the phone and is sent, in order, when it's back.

/** The request never reached the server. */
export class NoSignal extends Error {
  name = "NoSignal";
}
const LONGEST = 60 * 60_000;
const online = () => new Promise<void>((go) => {
  const t = setTimeout(done, 3000);
  function done() {
    clearTimeout(t);
    window.removeEventListener?.("online", done);
    go();
  }
  window.addEventListener?.("online", done);
});

/** Runs `ask` until it gets through. Safe to repeat: each request carries the count it changes, so nothing is added twice. */
export async function untilSent<T>(ask: () => Promise<T>, lost: () => void, got: () => void): Promise<T> {
  const since = Date.now();
  let waited = false;
  let again = 0;
  for (;;) {
    try {
      const r = await ask();
      if (waited) got();
      return r;
    } catch (e) {
      if (e instanceof NoSignal && Date.now() - since < LONGEST) {
        waited = true;
        lost();
        await online();
        // Several recordings at once, just after the signal is back, can be too many for a moment.
      } else if (waited && !(e instanceof NoSignal) && again++ < 3) await new Promise((r) => setTimeout(r, 4000));
      else throw e;
    }
  }
}
