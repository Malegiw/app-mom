import type { RecordingOptions, RecordingSession } from "./recorder";
import { t } from "./i18n";
import type { Lang } from "./types";

/**
 * The bridge to the Notula app for iPhone and iPad (see `ios/`). iOS never lets a web page keep the
 * microphone once it is minimized, so inside that app the recording is made by the app itself and
 * this file reads it back. In a normal browser nothing here runs.
 */

interface NativeHandler {
  postMessage: (message: Record<string, unknown>) => Promise<unknown>;
}

export type NativeState = "idle" | "recording" | "paused" | "interrupted";

export interface NativeStatus {
  state: NativeState;
  id: string;
  meta: string;
  /** Samples written so far, at 16 kHz. */
  samples: number;
  seconds: number;
  level: number;
  /** True when iOS is handing over pure silence, usually because another app holds the microphone. */
  muted: boolean;
}

/** What Notula needs to put a recording back in its meeting after the page was reloaded or closed. */
export interface RecordingMeta {
  meetingId: string;
  sessionId: string;
  base: number;
  language: string;
  mode: string;
  startedAt: number;
}

export const NATIVE_RATE = 16_000;
const FRAME = 1_600;
const READ_SAMPLES = 160_000;
const AUDIO_SLICE = 1_048_576;

function handler(): NativeHandler | null {
  if (typeof window === "undefined") return null;
  const webkit = (window as unknown as { webkit?: { messageHandlers?: { notula?: NativeHandler } } }).webkit;
  return webkit?.messageHandlers?.notula ?? null;
}

/** True inside the Notula app for iPhone and iPad. */
export const isNative = () => handler() !== null;

/** Sends one command to the app and waits for its answer. */
export async function callNative<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  const target = handler();
  if (!target) throw new Error(t("Aplikasi Notula untuk iPhone dan iPad tidak ditemukan.", "The Notula app for iPhone and iPad was not found."));
  try {
    return (await target.postMessage({ command, ...args })) as T;
  } catch (cause) {
    throw new Error(cause instanceof Error && cause.message ? cause.message : t("Aplikasi Notula tidak menjawab.", "The Notula app did not answer."));
  }
}

export function bytesFromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** 16-bit little-endian samples to the -1..1 floats the live transcript works with. */
export function floatsFromPcm(bytes: Uint8Array): Float32Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const samples = new Float32Array(Math.floor(bytes.byteLength / 2));
  for (let i = 0; i < samples.length; i += 1) samples[i] = view.getInt16(i * 2, true) / 0x8000;
  return samples;
}

export function parseMeta(raw: string): RecordingMeta | null {
  try {
    const value = JSON.parse(raw) as Partial<RecordingMeta>;
    if (typeof value.meetingId !== "string" || typeof value.sessionId !== "string") return null;
    return {
      meetingId: value.meetingId,
      sessionId: value.sessionId,
      base: Number(value.base) || 0,
      language: value.language ?? "id",
      mode: value.mode ?? "off",
      startedAt: Number(value.startedAt) || Date.now(),
    };
  } catch {
    return null;
  }
}

export const nativeStatus = () => callNative<NativeStatus>("status");

/** The app's own messages (permission, interruptions, no connection) follow the language of the page. */
export function tellNativeLanguage(lang: Lang): void {
  if (isNative()) void callNative("language", { language: lang }).catch(() => undefined);
}

export interface Leftover {
  id: string;
  meta: string;
  seconds: number;
}

export const nativeLeftovers = () => callNative<Leftover[]>("leftovers");
export const nativeDiscard = (id: string) => callNative<boolean>("discard", { id });

async function readAudio(id: string, bytes: number): Promise<Blob> {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  while (offset < bytes) {
    const part = bytesFromBase64(await callNative<string>("audio", { id, offset, length: AUDIO_SLICE }));
    if (part.length === 0) throw new Error(t("Rekaman tidak terbaca sampai selesai.", "The recording could not be read to the end."));
    parts.push(part);
    offset += part.length;
  }
  return new Blob(parts, { type: "audio/mp4" });
}

/** Turns a recording that was never saved into an audio file. */
export async function recoverRecording(id: string): Promise<Blob> {
  const { bytes } = await callNative<{ bytes: number }>("recover", { id });
  return readAudio(id, bytes);
}

export interface NativeSessionOptions extends RecordingOptions {
  id: string;
  meta: RecordingMeta;
  /** Continue a recording that is already running, from this position in seconds. */
  adoptFrom?: number;
}

/** A recording made by the app. It carries on while Notula is minimized or the screen is locked. */
export async function startNativeRecording(options: NativeSessionOptions): Promise<RecordingSession> {
  const adopting = options.adoptFrom !== undefined;
  const id = options.id;
  let status = adopting ? await nativeStatus() : await callNative<NativeStatus>("start", { id, meta: JSON.stringify(options.meta) });
  if (status.id !== id) throw new Error(t("Rekaman itu sudah tidak berjalan.", "That recording is no longer running."));

  let heard = Math.floor((options.adoptFrom ?? 0) * NATIVE_RATE);
  let reading: Promise<void> = Promise.resolve();
  let closed = false;

  /** Hands over up to one read of new samples. Returns false when there was nothing new. */
  const readOnce = async (limit: number): Promise<boolean> => {
    const available = limit - heard;
    if (!options.onPcm || available <= 0) return false;
    const samples = floatsFromPcm(bytesFromBase64(await callNative<string>("samples", { id, from: heard, count: Math.min(available, READ_SAMPLES) })));
    if (samples.length === 0) return false;
    heard += samples.length;
    for (let i = 0; i < samples.length; i += FRAME) options.onPcm(samples.subarray(i, i + FRAME));
    return true;
  };

  /** Waits while the engine is still busy, so an hour of sound is never held in memory at once. */
  const whenReady = async () => {
    while (options.busy?.()) await new Promise((resolve) => window.setTimeout(resolve, 150));
  };

  const tick = async () => {
    try {
      const next = await nativeStatus();
      if (closed || next.id !== id) return;
      status = next;
      // Only a steady trickle here. After a long time away, whole stretches wait to be heard.
      if (!options.busy?.()) await readOnce(status.samples);
    } catch {
      // The next tick asks again.
    }
  };
  const timer = window.setInterval(() => {
    reading = reading.then(tick);
  }, 200);

  const close = async () => {
    closed = true;
    window.clearInterval(timer);
    await reading;
  };

  return {
    mime: "audio/mp4",
    sampleRate: NATIVE_RATE,
    level: () => status.level,
    seconds: () => status.seconds,
    trouble: () => (status.state === "interrupted" ? "interrupted" : status.muted ? "muted" : null),
    backlogSeconds: () => Math.max(0, status.samples - heard) / NATIVE_RATE,
    pause: () => void callNative("pause").catch(() => undefined),
    resume: () => void callNative("resume").catch(() => undefined),
    stop: async () => {
      await close();
      const result = await callNative<{ seconds: number; bytes: number }>("stop");
      status = { ...status, state: "idle", level: 0, seconds: result.seconds, samples: Math.round(result.seconds * NATIVE_RATE) };
      return readAudio(id, result.bytes);
    },
    drain: async () => {
      do await whenReady();
      while (await readOnce(status.samples));
    },
    release: async () => {
      await nativeDiscard(id);
    },
    cancel: () => {
      void close()
        .then(() => callNative("stop"))
        .then(() => nativeDiscard(id))
        .catch(() => undefined);
    },
  };
}
