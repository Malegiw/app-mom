import { useSyncExternalStore } from "react";
import type { EngineSegment, TranscribeOptions } from "./engine";
import { t } from "./i18n";
import { callNative, isNative } from "./native";
import type { Lang } from "./types";

/**
 * Speech to text on the iPhone or iPad itself, with Apple's own speech model. Only the Notula app
 * for iPhone and iPad offers it (see `ios/Notula/DeviceTranscriber.swift`). No computer is needed
 * and the sound never leaves the device.
 */

export interface DeviceSpeech {
  /** "missing" means the language can be downloaded once. */
  state: "unknown" | "unsupported" | "missing" | "downloading" | "ready";
  percent: number;
  error?: string;
}

const UNKNOWN: DeviceSpeech = { state: "unknown", percent: 0 };
let speech: Record<Lang, DeviceSpeech> = { id: UNKNOWN, en: UNKNOWN };
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const deviceSpeech = (language: Lang): DeviceSpeech => speech[language];

export function useDeviceSpeech(language: Lang): DeviceSpeech {
  return useSyncExternalStore(subscribe, () => speech[language]);
}

/** Asks the app what it can do. In a normal browser nothing changes. */
export async function refreshDeviceSpeech(language: Lang): Promise<DeviceSpeech> {
  if (!isNative()) return UNKNOWN;
  // An app from before this feature does not know the command.
  const next = await callNative<DeviceSpeech>("speech", { language }).catch((): DeviceSpeech => ({ state: "unsupported", percent: 0 }));
  speech = { ...speech, [language]: next };
  listeners.forEach((listener) => listener());
  // A download goes on whichever page is open, so its progress is followed from here.
  clearTimeout(following[language]);
  if (next.state === "downloading") following[language] = setTimeout(() => void refreshDeviceSpeech(language), 700);
  return next;
}

const following: Partial<Record<Lang, ReturnType<typeof setTimeout>>> = {};
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Downloads a language once. Afterwards it works without internet. */
export async function downloadDeviceSpeech(language: Lang): Promise<void> {
  await callNative("speechDownload", { language }).catch(() => undefined);
  await refreshDeviceSpeech(language);
}

/** One word with its start and end in seconds, as the app returns it. */
export type TimedWord = [start: number, end: number, text: string];

const SENTENCE_END = /[.?!]["')\]]?\s*$/;
/** A silence this long starts a new line, even without punctuation. */
const PAUSE_SEC = 1.2;
const MAX_LINE_SEC = 25;

/** Groups words into short lines, each with the time it was said, the way Whisper returns them. */
export function linesFromWords(words: TimedWord[]): EngineSegment[] {
  const lines: EngineSegment[] = [];
  let line: EngineSegment | null = null;
  const close = () => {
    if (line?.text.trim()) lines.push({ ...line, text: line.text.trim().replace(/\s+/g, " ") });
    line = null;
  };
  for (const [start, end, text] of words) {
    const word = text.trim();
    // Punctuation arrives as a word of its own, sometimes after a long silence. It ends the line before it.
    if (word && !/[\p{L}\p{N}]/u.test(word)) {
      const before: EngineSegment | undefined = line ?? lines.at(-1);
      if (before && !/[.?!,;:]$/.test(before.text.trim())) before.text = before.text.trimEnd() + word;
      if (line && SENTENCE_END.test(word)) close();
      continue;
    }
    if (!word) {
      if (line) line.text += " ";
      continue;
    }
    if (line && (start - line.end > PAUSE_SEC || end - line.start > MAX_LINE_SEC)) close();
    if (line) {
      line.text += text;
      line.end = Math.max(line.end, end);
    } else {
      line = { start, end, text };
    }
    if (SENTENCE_END.test(text)) close();
  }
  close();
  return lines;
}

/** 768 KB per message: a multiple of three, so every piece is complete base64 on its own. */
const PIECE = 786_432;

function base64Of(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 32_768) binary += String.fromCharCode(...bytes.subarray(i, i + 32_768));
  return btoa(binary);
}

const KINDS: [RegExp, string][] = [
  [/wav/, "wav"],
  [/mpeg|mp3/, "mp3"],
  [/quicktime|mov$/, "mov"],
  [/^video\/mp4/, "mp4"],
  [/mp4|m4a/, "m4a"],
  [/aac/, "aac"],
  [/flac/, "flac"],
];

/** Which kind of file to call it, by its type or else its name. Apple's file reader does not open WebM and Ogg. */
export function kindOf(mime: string, name = ""): string | null {
  const known = mime || name.toLowerCase().replace(/^.*\./, "audio/");
  if (/webm|ogg|matroska|mkv/.test(known)) return null;
  return KINDS.find(([pattern]) => pattern.test(known))?.[1] ?? "m4a";
}

export interface DeviceOptions extends TranscribeOptions {
  /** People and terms from the meeting, which the model would otherwise misspell. */
  names?: string[];
}

export async function deviceTranscribe(audio: Blob, options: DeviceOptions): Promise<{ segments: EngineSegment[]; durationSec: number }> {
  const kind = kindOf(audio.type, audio instanceof File ? audio.name : "");
  if (!kind) throw new Error(t("Jenis berkas suara ini tidak bisa dibaca di iPhone atau iPad.", "This type of sound file cannot be read on an iPhone or iPad."));
  const id = await callNative<string>("speechOpen", { kind });
  const stopIfAsked = () => {
    if (options.signal?.aborted) throw new DOMException(t("Dibatalkan", "Cancelled"), "AbortError");
  };
  try {
    for (let at = 0; at < audio.size; at += PIECE) {
      stopIfAsked();
      const bytes = new Uint8Array(await audio.slice(at, at + PIECE).arrayBuffer());
      await callNative("speechAppend", { id, data: base64Of(bytes) });
      options.onProgress?.({ stage: "convert", percent: Math.round((at / audio.size) * 100) });
    }
    await callNative("speechRun", { id, language: options.language, names: options.names ?? [] });
    for (;;) {
      stopIfAsked();
      const status = await callNative<{ done: boolean; percent: number; error?: string; seconds?: number; words?: TimedWord[] }>("speechStatus", { id });
      options.onProgress?.({ stage: "transcribe", percent: status.percent });
      if (status.done) {
        if (status.error) throw new Error(status.error);
        return { segments: linesFromWords(status.words ?? []), durationSec: status.seconds ?? 0 };
      }
      await pause(250);
    }
  } catch (cause) {
    void callNative("speechCancel", { id }).catch(() => undefined);
    throw cause;
  }
}
