import { useSyncExternalStore } from "react";
import type { DetailLevel, Lang } from "./types";

export interface Settings {
  /** Claude API key. Kept in this browser only and sent only to api.anthropic.com. */
  anthropicKey: string;
  model: string;
  /** ElevenLabs API key for turning recorded audio into text. Optional. */
  elevenLabsKey: string;
  /** Language the minutes are written in. */
  language: Lang;
  /** Language of the buttons and explanations. */
  uiLanguage: Lang;
  theme: ThemeChoice;
  /** Color theme, one of PALETTES in appearance.ts. */
  palette: string;
  /** Size of the text in minutes and transcripts. */
  readingSize: ReadingSize;
  /** How thorough the minutes are. */
  detail: DetailLevel;
  organization: string;
  notetaker: string;
  /** Address of the Notula engine. Empty means "find it automatically". */
  engineUrl: string;
  /** Access code for an engine reached over Wi-Fi. */
  engineCode: string;
  /** Which Claude model the engine asks Claude Code for. Empty means Claude Code's own default. */
  engineModel: string;
  /** Inside the app for iPhone and iPad: who turns speech into text and has the minutes written. */
  workMode: WorkMode;
  /** The shortcut that connects Notula to the Claude app on this device has passed its test. */
  claudeShortcut: boolean;
  /** Build the minutes as soon as a recording ends. */
  autoMinutes: boolean;
  /** After a live recording, transcribe the whole file once more for accuracy. */
  refineTranscript: boolean;
  /** Reduce imported videos to their audio before upload and storage. */
  importAudioOnly: boolean;
  /** Ask Claude to draw pictures for the minutes. */
  makeVisuals: boolean;
}

/** "auto": the computer when it answers, otherwise this device. */
export type WorkMode = "auto" | "device" | "engine";
export type ThemeChoice = "system" | "light" | "dark";
export type ReadingSize = "normal" | "large" | "xlarge";

const DEFAULTS: Settings = {
  anthropicKey: "",
  model: "claude-opus-5-5",
  elevenLabsKey: "",
  language: "id",
  uiLanguage: "id",
  theme: "system",
  palette: "blue",
  readingSize: "normal",
  detail: "full",
  organization: "",
  notetaker: "",
  engineUrl: "",
  engineCode: "",
  engineModel: "default",
  workMode: "auto",
  claudeShortcut: false,
  autoMinutes: true,
  refineTranscript: true,
  importAudioOnly: true,
  makeVisuals: true,
};

const KEY = "notula.settings.v1";
const listeners = new Set<() => void>();
let cache: Settings | null = null;

function read(): Settings {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(KEY);
    cache = raw ? { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) } : DEFAULTS;
  } catch {
    cache = DEFAULTS;
  }
  return cache;
}

export function getSettings(): Settings {
  return read();
}

export function saveSettings(patch: Partial<Settings>): void {
  cache = { ...read(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    // Private windows can refuse storage. The settings still apply until the tab closes.
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY) {
      cache = null;
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** Runs `listener` after every change, from this tab or another one. */
export const onSettingsChange = (listener: () => void) => subscribe(listener);

export function useSettings(): Settings {
  return useSyncExternalStore(subscribe, read, () => DEFAULTS);
}
