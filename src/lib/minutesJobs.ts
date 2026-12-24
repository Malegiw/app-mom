import { useCallback, useSyncExternalStore } from "react";
import { holdPage } from "./activity";
import { askClaudeApp, checkAnswer, ClaudeAppError, forgetRequest, pendingRequest, TEST_ID } from "./claudeApp";
import { addAsset, db, deleteGeneratedImages, listAssets, updateAsset, updateMeeting } from "./db";
import { engineClaude, EngineError, getEngine, refreshEngine, type EngineInfo } from "./engine";
import { safeFileName } from "./format";
import { buildHandoffPrompt, HandoffError, parseHandoffReply } from "./handoff";
import { isUntitled, t } from "./i18n";
import { blobToDataUrl, dataUrlToBase64, normalizeImage } from "./images";
import { meetingBrief, MinutesWithVisualsSchema, outputJsonSchema, systemPrompt, toMinutes, type GeneratedMinutes, type GeneratedVisual } from "./minutesPrompt";
import { isNative } from "./native";
import { getSettings, saveSettings, type Settings } from "./settings";
import type { ModelImage } from "./summarize";
import { workModeOf } from "./transcribe";
import { uid, type Asset, type Attendee, type DetailLevel, type Lang, type Meeting, type Minutes } from "./types";
import { rasterizeSvg, sanitizeSvg } from "./visuals";

/** The most pictures sent along with one transcript. More than this adds cost without adding much. */
const MAX_IMAGES = 10;

/**
 * Who writes the minutes.
 * "engine": Claude Code on the engine's computer, paid for by the owner's Claude subscription.
 * "app": the Claude app on this iPhone or iPad, under the same subscription, through one shortcut.
 * "api": the Anthropic API with the key from Settings.
 * null: neither is set up, so the person copies a prompt to claude.ai or writes by hand.
 */
export type MinutesProvider = "engine" | "app" | "api" | null;

export function pickProvider(engine: Pick<EngineInfo, "state" | "claude">, settings: Pick<Settings, "anthropicKey" | "workMode" | "claudeShortcut">): MinutesProvider {
  const mode = workModeOf(settings);
  if (mode !== "device" && engine.state === "ready" && engine.claude.installed && engine.claude.loggedIn) return "engine";
  if (mode !== "engine" && isNative() && settings.claudeShortcut) return "app";
  if (settings.anthropicKey.trim()) return "api";
  return null;
}

/** Whether minutes may start by themselves when a recording ends: only on the person's own subscription. */
export const writesByItself = (provider: MinutesProvider): boolean => provider === "engine" || provider === "app";

/** Adds people the model found in the transcript, and fills in roles that were left empty. */
export function mergeAttendees(current: Attendee[], found: { name: string; role: string }[]): Attendee[] {
  const merged = current.map((attendee) => ({ ...attendee }));
  const byName = new Map(merged.map((attendee) => [attendee.name.trim().toLowerCase(), attendee]));
  for (const person of found) {
    const name = person.name.trim();
    if (!name) continue;
    const existing = byName.get(name.toLowerCase());
    if (existing) {
      if (!existing.role.trim() && person.role.trim()) existing.role = person.role.trim();
      continue;
    }
    const added: Attendee = { id: uid(), name, role: person.role.trim(), org: "", present: true };
    merged.push(added);
    byName.set(name.toLowerCase(), added);
  }
  return merged;
}

/** Turns the pictures Claude drew into stored images, replacing any earlier set. Returns how many were kept. */
export async function saveVisuals(meetingId: string, visuals: GeneratedVisual[]): Promise<number> {
  await deleteGeneratedImages(meetingId);
  let kept = 0;
  for (const visual of visuals.slice(0, 4)) {
    const svg = sanitizeSvg(visual.svg);
    if (!svg) continue;
    try {
      const picture = await rasterizeSvg(svg);
      const title = visual.title.trim() || `${t("Ilustrasi", "Illustration")} ${kept + 1}`;
      const caption = visual.caption.trim();
      await addAsset({
        meetingId,
        kind: "image",
        name: `${safeFileName(title)}.png`,
        mime: "image/png",
        blob: picture.blob,
        caption: caption ? `${title}. ${caption}` : title,
        width: picture.width,
        height: picture.height,
        generated: true,
      });
      kept += 1;
    } catch {
      // A drawing the browser cannot render is skipped. The minutes are still complete without it.
    }
  }
  return kept;
}

/** Tasks that were ticked off stay ticked when the same task comes back in a new version. */
export function carryDone(next: Minutes, before: Minutes | null): Minutes {
  const done = new Set((before?.actionItems ?? []).filter((item) => item.done).map((item) => item.task.trim().toLowerCase()));
  if (done.size === 0) return next;
  return { ...next, actionItems: next.actionItems.map((item) => (done.has(item.task.trim().toLowerCase()) ? { ...item, done: true } : item)) };
}

/** Stores new minutes. The version they replace is kept, so a rewrite can always be taken back. */
export async function storeMinutes(meeting: Meeting, generated: GeneratedMinutes, model: string, origin: { language: Lang; detail: DetailLevel }): Promise<void> {
  const fresh = (await db.meetings.get(meeting.id)) ?? meeting;
  const title = generated.title.trim();
  await updateMeeting(meeting.id, {
    minutes: carryDone(toMinutes(generated, model, { ...origin, segments: fresh.segments }), fresh.minutes),
    ...(fresh.minutes ? { previousMinutes: fresh.minutes } : {}),
    attendees: mergeAttendees(fresh.attendees, generated.attendees),
    ...(isUntitled(fresh.title) && title ? { title } : {}),
  });
}

async function picturesForModel(assets: Asset[]): Promise<ModelImage[]> {
  const images: ModelImage[] = [];
  for (const asset of assets) {
    const scaled = await normalizeImage(asset.blob, 1568, 0.82);
    images.push({ base64: dataUrlToBase64(await blobToDataUrl(scaled.blob)) });
  }
  return images;
}

export interface MinutesJob {
  working: boolean;
  /** What is happening right now, for the status line. */
  stage: "writing" | "drawing" | "app";
  /** Characters written so far, as a sign of progress. */
  progress: number;
  error: string | null;
}

const RESTING: MinutesJob = { working: false, stage: "writing", progress: 0, error: null };
/** Jobs live outside any screen, so Claude keeps writing while another page is open. */
const jobs = new Map<string, MinutesJob>();
const controllers = new Map<string, AbortController>();
const listeners = new Set<() => void>();

function patch(id: string, change: Partial<MinutesJob>) {
  jobs.set(id, { ...(jobs.get(id) ?? RESTING), ...change });
  listeners.forEach((listener) => listener());
}

/** Runs one job per meeting, with its progress and errors on screen. Resolves to true when it succeeded. */
async function runJob(meetingId: string, work: (signal: AbortSignal) => Promise<void>): Promise<boolean> {
  if (controllers.has(meetingId)) return false;
  const abort = new AbortController();
  controllers.set(meetingId, abort);
  const release = holdPage();
  patch(meetingId, { working: true, stage: "writing", progress: 0, error: null });
  try {
    await work(abort.signal);
    return true;
  } catch (cause) {
    const known = cause instanceof EngineError || cause instanceof ClaudeAppError;
    if (!abort.signal.aborted) patch(meetingId, { error: known ? cause.message : t("Notulen gagal dibuat. Coba lagi beberapa saat lagi.", "The minutes could not be written. Try again in a while.") });
    return false;
  } finally {
    controllers.delete(meetingId);
    patch(meetingId, { working: false });
    release();
  }
}

/** Waits until the Claude app has answered this request. Only one can wait at a time. */
async function appAnswer(id: string, signal: AbortSignal) {
  for (;;) {
    // A newer request took its place. Its answer belongs to another meeting.
    if (pendingRequest()?.id !== id) throw new ClaudeAppError(t("Permintaan ini digantikan oleh permintaan lain ke aplikasi Claude. Buat notulennya sekali lagi.", "Another request to the Claude app took the place of this one. Write these minutes once more."));
    if (signal.aborted) {
      await forgetRequest();
      throw new DOMException(t("Dibatalkan", "Cancelled"), "AbortError");
    }
    const outcome = await checkAnswer();
    if (outcome?.request.id === id) return outcome;
    await new Promise((resolve) => setTimeout(resolve, 700));
  }
}

/** Stores the answer of the Claude app. It is let go of only once it is saved, or proves unusable. */
async function storeAppAnswer(meetingId: string, signal: AbortSignal): Promise<void> {
  patch(meetingId, { stage: "app" });
  const { request, answer, error } = await appAnswer(meetingId, signal);
  if (answer === undefined) {
    await forgetRequest();
    throw new ClaudeAppError(error ?? t("Aplikasi Claude tidak menjawab.", "The Claude app did not answer."));
  }
  const meeting = await db.meetings.get(meetingId);
  try {
    if (meeting) await storeMinutes(meeting, parseHandoffReply(answer), "claude.ai", { language: request.language, detail: request.detail });
  } catch (cause) {
    if (!(cause instanceof HandoffError)) throw cause;
    await forgetRequest();
    throw new ClaudeAppError(
      t("Jawaban aplikasi Claude tidak lengkap, jadi notulen belum dibuat. Coba lagi dengan rincian lebih singkat, atau pakai salin-tempel lewat claude.ai.", "The Claude app's answer was incomplete, so no minutes were made. Try again with less detail, or copy and paste through claude.ai."),
    );
  }
  await forgetRequest();
}

/**
 * Sends one short question through the shortcut. When the answer comes back, the Claude app counts
 * as connected.
 */
export async function testClaudeApp(signal: AbortSignal): Promise<void> {
  await askClaudeApp(t("Ini uji sambungan dari Notula. Balas hanya dengan satu kata: siap", "This is a connection test from Notula. Reply with one word only: ready"), { id: TEST_ID, language: "id", detail: "brief" }, signal);
  await finishTest(signal);
}

async function finishTest(signal: AbortSignal): Promise<void> {
  const { answer, error } = await appAnswer(TEST_ID, signal);
  await forgetRequest();
  // A shortcut that stopped working is no longer used for minutes.
  saveSettings({ claudeShortcut: Boolean(answer?.trim()) });
  if (!answer?.trim()) throw new ClaudeAppError(error ?? t("Pintasan berjalan, tetapi jawaban Claude kosong. Periksa langkah kedua dan ketiga.", "The shortcut ran, but Claude's answer was empty. Check the second and third step."));
}

/** After a restart: picks up what the Claude app answered while Notula was closed. Resolves to the meeting, if any. */
export async function resumeClaudeApp(): Promise<string | null> {
  const request = pendingRequest();
  if (!request || !isNative() || controllers.has(request.id)) return null;
  // After a day nobody is waiting for it any more.
  if (Date.now() - request.askedAt > 86_400_000) {
    await forgetRequest();
    return null;
  }
  if (request.id === TEST_ID) {
    await finishTest(new AbortController().signal).catch(() => undefined);
    return null;
  }
  return (await runJob(request.id, (signal) => storeAppAnswer(request.id, signal))) ? request.id : null;
}

/** Writes the minutes of a meeting. Resolves to true once they are stored. */
export async function writeMinutes(meetingId: string, chosen?: DetailLevel): Promise<boolean> {
  const settings = getSettings();
  const detail = chosen ?? settings.detail;
  const onProgress = (progress: number) => patch(meetingId, { progress });
  return runJob(meetingId, async (signal) => {
    const meeting = await db.meetings.get(meetingId);
    if (!meeting || meeting.segments.length === 0) throw new EngineError(t("Transkrip masih kosong. Rekam, impor, atau tempel transkrip lebih dulu.", "The transcript is still empty. Record, import, or paste one first."), "empty");

    const engine = getEngine().state === "checking" ? await refreshEngine() : getEngine();
    const provider = pickProvider(engine, settings);
    if (!provider) {
      throw new EngineError(
        isNative()
          ? t("Claude belum terhubung di perangkat ini. Hubungkan aplikasi Claude di Pengaturan, atau pakai cara salin-tempel ke claude.ai.", "Claude is not connected on this device yet. Connect the Claude app in Settings, or copy and paste through claude.ai.")
          : t("Notulen otomatis belum tersedia di perangkat ini. Nyalakan mesin Notula di komputer, atau pakai cara salin-tempel ke claude.ai.", "Automatic minutes are not available on this device yet. Start the Notula engine on your computer, or copy and paste through claude.ai."),
        "no_provider",
      );
    }

    if (provider === "app") {
      // Text only: the "Ask Claude" action takes no pictures, and drawings would make the answer too long for it.
      patch(meetingId, { stage: "app" });
      await askClaudeApp(buildHandoffPrompt(meeting, settings.language, detail, false), { id: meetingId, language: settings.language, detail }, signal);
      await storeAppAnswer(meetingId, signal);
      return;
    }

    // Only pictures the person added are shown to Claude. Its own earlier drawings are not.
    const assets = (await listAssets(meetingId, "image")).filter((asset) => !asset.generated).slice(0, MAX_IMAGES);
    const images = await picturesForModel(assets);
    let captions: { index: number; caption: string }[] = [];

    if (provider === "engine") {
      const withVisuals = settings.makeVisuals;
      const answer = await engineClaude({
        system: systemPrompt(settings.language, withVisuals, detail),
        prompt: meetingBrief(meeting, images.length),
        schema: outputJsonSchema(withVisuals),
        images: images.map((image) => ({ base64: image.base64, mediaType: "image/jpeg" })),
        model: settings.engineModel === "default" ? "" : settings.engineModel,
        signal,
        onProgress,
      });
      const parsed = MinutesWithVisualsSchema.safeParse(answer.output);
      if (!parsed.success) throw new EngineError(t("Jawaban Claude tidak sesuai format notulen. Coba buat ulang.", "Claude's answer did not follow the minutes format. Try again."), "bad_output");
      captions = parsed.data.imageCaptions;
      await storeMinutes(meeting, parsed.data, answer.model || "claude", { language: settings.language, detail });
      if (withVisuals) {
        patch(meetingId, { stage: "drawing" });
        await saveVisuals(meetingId, parsed.data.visuals);
      }
    } else {
      // The Anthropic client is only needed on this path, so it stays out of the first download.
      const { generateMinutes, SummaryError } = await import("./summarize");
      const result = await generateMinutes({
        apiKey: settings.anthropicKey,
        model: settings.model,
        language: settings.language,
        detail,
        meeting,
        images,
        signal,
        onProgress,
      }).catch((cause: unknown) => {
        // Its messages are already written for the person reading them: pass them through as they are.
        throw cause instanceof SummaryError ? new EngineError(cause.message, "api") : cause;
      });
      captions = result.imageCaptions;
      await storeMinutes(meeting, result, settings.model, { language: settings.language, detail });
    }

    // Captions the person already wrote stay as they are.
    for (const { index, caption } of captions) {
      const asset = assets[index - 1];
      if (asset && !asset.caption.trim() && caption.trim()) await updateAsset(asset.id, { caption: caption.trim() });
    }
  });
}

export interface MinutesGenerator extends MinutesJob {
  generate: (detail?: DetailLevel) => Promise<boolean>;
  cancel: () => void;
  clearError: () => void;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function useMinutesGenerator(meetingId: string): MinutesGenerator {
  const job = useSyncExternalStore(subscribe, () => jobs.get(meetingId) ?? RESTING);
  const generate = useCallback((detail?: DetailLevel) => writeMinutes(meetingId, detail), [meetingId]);
  const cancel = useCallback(() => controllers.get(meetingId)?.abort(), [meetingId]);
  const clearError = useCallback(() => patch(meetingId, { error: null }), [meetingId]);
  return { ...job, generate, cancel, clearError };
}
