import { useSyncExternalStore } from "react";
import { z } from "@/config/zod";

export const CATEGORIES = ["board", "marks", "results", "training"] as const;
export type Category = (typeof CATEGORIES)[number];

const volume = z.number().min(0).max(100);
const channel = z.object({ on: z.boolean(), volume });
const schema = z.object({ on: z.boolean(), volume, board: channel, marks: channel, results: channel, training: channel });
export type SoundSettings = z.infer<typeof schema>;

export const DEFAULTS: SoundSettings = {
  on: true,
  volume: 65,
  board: { on: true, volume: 85 },
  // Only wood by default, as on other chess sites. Notes for quality and results are there for those who want them.
  marks: { on: false, volume: 60 },
  results: { on: false, volume: 70 },
  training: { on: true, volume: 65 },
};

/** The number goes up when the defaults change so much that an older choice no longer fits. */
const KEY = "plytrace:sound:2";
const listeners = new Set<() => void>();
let current: SoundSettings | null = null;

function read(): SoundSettings {
  try {
    const stored = schema.safeParse(JSON.parse(localStorage.getItem(KEY) ?? "null"));
    return stored.success ? stored.data : DEFAULTS;
  } catch {
    // Private windows can refuse storage, and a value can be damaged. Both start from the defaults.
    return DEFAULTS;
  }
}

export const soundSettings = () => (current ??= typeof window === "undefined" ? DEFAULTS : read());

export function saveSoundSettings(next: SoundSettings) {
  current = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Still applies until the page closes.
  }
  listeners.forEach((l) => l());
}

export function onSoundSettings(listener: () => void): () => void {
  if (!listeners.size) window.addEventListener("storage", reload);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) window.removeEventListener("storage", reload);
  };
}

/** Another tab changed something. */
function reload(event: StorageEvent) {
  if (event.key !== KEY && event.key !== null) return;
  current = read();
  listeners.forEach((l) => l());
}

export const useSoundSettings = () => useSyncExternalStore(onSoundSettings, soundSettings, () => DEFAULTS);
