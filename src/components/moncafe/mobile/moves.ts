"use client";
// The slide between a screen and what opens from it (staff-moves.css).
import { flushSync } from "react-dom";
import "./staff-moves.css";

let moving: ViewTransition | undefined;
/** Changes the screen with a slide: "in" to a chat, "out" of it. Older phones, and people who turn motion off, just get the change. */
export function go(way: "in" | "out", change: () => void) {
  if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return change();
  const root = document.documentElement;
  const move = document.startViewTransition(() => {
    root.dataset.go = way;
    flushSync(change);
  });
  const mine = (moving = move);
  void move.ready.catch(() => {}); // Skipped by a newer one, or the app is in the background.
  void move.finished.catch(() => {}).then(() => mine === moving && delete root.dataset.go);
}
