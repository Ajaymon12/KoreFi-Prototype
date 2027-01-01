"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { mc } from "./client";
import type { ChatModel } from "./pieces";

// The model picked for the chat, remembered in this browser. Nothing saved means the default, so the default can
// change on the server without anyone being left on the old one.

const KEY = "korefi-chat-model";
const CHANGED = "korefi-chat-model";
// Kept here too, for a browser that blocks storage: the pick then lasts until the page is reloaded.
let picked: string | undefined;

export function savedModel(): string | undefined {
  try {
    return localStorage.getItem(KEY) ?? undefined;
  } catch {
    return picked;
  }
}

function saveModel(id: string | undefined) {
  picked = id;
  try {
    if (id) localStorage.setItem(KEY, id);
    else localStorage.removeItem(KEY);
  } catch {}
  window.dispatchEvent(new Event(CHANGED));
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", onChange); // another tab
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}

// Asked for once per page load, whichever chat box shows first.
let list: Promise<ChatModel[]> | null = null;
const load = () =>
  (list ??= mc.status().then(
    (s) => s.chatModels ?? [],
    () => {
      list = null; // try again with the next chat box
      return [];
    },
  ));

/** The models on offer (empty until loaded, or when there's no choice), the one in use, and how to change it. */
export function useChatModel() {
  const [models, setModels] = useState<ChatModel[]>([]);
  const saved = useSyncExternalStore(subscribe, savedModel, () => undefined);
  useEffect(() => {
    let on = true;
    void load().then((m) => on && setModels(m));
    return () => {
      on = false;
    };
  }, []);
  return { models, current: models.find((m) => m.id === saved && !m.off) ?? models[0], pick: (id: string) => saveModel(id === models[0]?.id ? undefined : id) };
}
