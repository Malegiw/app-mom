import { useCallback, useSyncExternalStore } from "react";
import { holdPage } from "./activity";
import { addAsset, db, deleteGeneratedImages, listAssets, updateAsset, updateMeeting } from "./db";
import { engineClaude, EngineError, getEngine, refreshEngine, type EngineInfo } from "./engine";
import { safeFileName } from "./format";
import { isUntitled, t } from "./i18n";
import { blobToDataUrl, dataUrlToBase64, normalizeImage } from "./images";
import { meetingBrief, MinutesWithVisualsSchema, outputJsonSchema, systemPrompt, toMinutes, type GeneratedMinutes, type GeneratedVisual } from "./minutesPrompt";
import { getSettings, type Settings } from "./settings";
import type { ModelImage } from "./summarize";
import { uid, type Asset, type Attendee, type DetailLevel, type Lang, type Meeting, type Minutes } from "./types";
import { rasterizeSvg, sanitizeSvg } from "./visuals";

/** The most pictures sent along with one transcript. More than this adds cost without adding much. */
const MAX_IMAGES = 10;

/**
 * Who writes the minutes.
 * "engine": Claude Code on the engine's computer, paid for by the owner's Claude subscription.
 * "api": the Anthropic API with the key from Settings.
 * null: neither is set up, so the person copies a prompt to claude.ai or writes by hand.
 */
export type MinutesProvider = "engine" | "api" | null;

export function pickProvider(engine: EngineInfo, settings: Pick<Settings, "anthropicKey">): MinutesProvider {
  if (engine.state === "ready" && engine.claude.installed && engine.claude.loggedIn) return "engine";
  if (settings.anthropicKey.trim()) return "api";
  return null;
}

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
  stage: "writing" | "drawing";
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

/** Writes the minutes of a meeting. Resolves to true once they are stored. */
export async function writeMinutes(meetingId: string, chosen?: DetailLevel): Promise<boolean> {
  if (controllers.has(meetingId)) return false;
  const settings = getSettings();
  const detail = chosen ?? settings.detail;
  const abort = new AbortController();
  controllers.set(meetingId, abort);
  const release = holdPage();
  patch(meetingId, { working: true, stage: "writing", progress: 0, error: null });
  const onProgress = (progress: number) => patch(meetingId, { progress });
  try {
    const meeting = await db.meetings.get(meetingId);
    if (!meeting || meeting.segments.length === 0) throw new EngineError(t("Transkrip masih kosong. Rekam, impor, atau tempel transkrip lebih dulu.", "The transcript is still empty. Record, import, or paste one first."), "empty");

    const engine = getEngine().state === "checking" ? await refreshEngine() : getEngine();
    const provider = pickProvider(engine, settings);
    if (!provider) {
      throw new EngineError(
        t("Notulen otomatis belum tersedia di perangkat ini. Nyalakan mesin Notula di komputer, atau pakai cara salin-tempel ke claude.ai.", "Automatic minutes are not available on this device yet. Start the Notula engine on your computer, or copy and paste through claude.ai."),
        "no_provider",
      );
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
        signal: abort.signal,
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
        signal: abort.signal,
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
    return true;
  } catch (cause) {
    if (!abort.signal.aborted) patch(meetingId, { error: cause instanceof EngineError ? cause.message : t("Notulen gagal dibuat. Coba lagi beberapa saat lagi.", "The minutes could not be written. Try again in a while.") });
    return false;
  } finally {
    controllers.delete(meetingId);
    patch(meetingId, { working: false });
    release();
  }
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
