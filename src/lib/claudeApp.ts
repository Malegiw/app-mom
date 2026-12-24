import { t } from "./i18n";
import { callNative, isNative } from "./native";
import { uid, type DetailLevel, type Lang } from "./types";

/**
 * Minutes through the Claude app on the same iPhone or iPad, under the person's own Claude plan.
 * Notula hands the transcript to one shortcut, the Claude app's "Ask Claude" action answers it, and
 * the shortcut brings the answer back (see `ios/Notula/ClaudeExchange.swift`). No API key, no
 * computer, and Notula never sees the person's Claude sign-in.
 */

/** Name of the shortcut the person makes once. The app starts it by this name. */
export const SHORTCUT_NAME = "Notula";

/** Stands for the connection test in Settings, where a meeting's id would be. */
export const TEST_ID = "uji";

export interface PendingRequest {
  /** The meeting, or `TEST_ID`. */
  id: string;
  /** Marks this one request. Claude repeats it, so a late answer never lands in another meeting. */
  key: string;
  language: Lang;
  detail: DetailLevel;
  askedAt: number;
}

const KEY = "notula.claude.pending";

export function pendingRequest(): PendingRequest | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null") as PendingRequest | null;
  } catch {
    return null;
  }
}

export class ClaudeAppError extends Error {}

interface Outcome {
  /** The key of the request it belongs to. */
  id: string;
  waiting?: boolean;
  answer?: string;
  error?: string;
}

const whenVisible = (signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const settle = () => {
      if (!signal.aborted && document.visibilityState !== "visible") return;
      document.removeEventListener("visibilitychange", settle);
      signal.removeEventListener("abort", settle);
      if (signal.aborted) reject(new DOMException(t("Dibatalkan", "Cancelled"), "AbortError"));
      else resolve();
    };
    document.addEventListener("visibilitychange", settle);
    signal.addEventListener("abort", settle);
    settle();
  });

/** Asks Claude to repeat the key of the request inside its JSON answer. */
const withKey = (prompt: string, key: string) => `${prompt}\n\nAdd one more field at the start of the JSON object: "request": "${key}"`;

/** The key an answer carries, or null when Claude left it out. */
export const keyIn = (answer: string): string | null => /"request"\s*:\s*"([^"]*)"/.exec(answer)?.[1] ?? null;

/** Starts the shortcut. iOS only lets an app that is on the screen do that, so it waits for that moment. */
export async function askClaudeApp(prompt: string, request: Omit<PendingRequest, "askedAt" | "key">, signal: AbortSignal): Promise<void> {
  if (!isNative()) throw new ClaudeAppError(t("Cara ini perlu aplikasi Notula untuk iPhone dan iPad.", "This needs the Notula app for iPhone and iPad."));
  await whenVisible(signal);
  const key = uid();
  localStorage.setItem(KEY, JSON.stringify({ ...request, key, askedAt: Date.now() }));
  const opened = await callNative<boolean>("claudeAsk", { id: key, prompt: request.id === TEST_ID ? prompt : withKey(prompt, key) });
  if (!opened) {
    await forgetRequest();
    throw new ClaudeAppError(t("Aplikasi Pintasan tidak bisa dibuka. Pasang Pintasan dari App Store, lalu coba lagi.", "The Shortcuts app could not be opened. Install Shortcuts from the App Store, then try again."));
  }
}

export async function forgetRequest(): Promise<void> {
  localStorage.removeItem(KEY);
  await callNative("claudeClear").catch(() => undefined);
}

/**
 * Looks once whether Claude has answered. Returns null while it is still busy. The answer stays on
 * the device until `forgetRequest`, so nothing is lost if Notula closes before it is saved.
 */
export async function checkAnswer(): Promise<{ request: PendingRequest; answer?: string; error?: string } | null> {
  const request = pendingRequest();
  if (!request || !isNative()) return null;
  const outcome = await callNative<Outcome>("claudeStatus").catch(() => null);
  if (!outcome || outcome.id !== request.key) return null;
  if (outcome.answer !== undefined) {
    const key = keyIn(outcome.answer);
    if (key === null || key === request.key) return { request, answer: outcome.answer };
    // The answer to an earlier request that was cancelled. The right one is still on its way.
    await callNative("claudeDrop").catch(() => undefined);
    return null;
  }
  if (outcome.error !== undefined) return { request, error: outcome.error };
  return null;
}

/** What the Shortcuts app calls the steps, in the language of this device. */
export interface StepNames {
  get: string;
  ask: string;
  save: string;
}

export async function stepNames(): Promise<StepNames> {
  const names = await callNative<StepNames>("claudeSteps").catch(() => null);
  return names ?? { get: t("Ambil transkrip untuk Claude", "Get transcript for Claude"), ask: t("Tanya Claude", "Ask Claude"), save: t("Simpan notulen dari Claude", "Save minutes from Claude") };
}

export const openShortcuts = () => callNative<boolean>("openShortcuts");
