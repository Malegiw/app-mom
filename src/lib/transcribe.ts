import { deviceSpeech, deviceTranscribe, useDeviceSpeech, type DeviceOptions, type DeviceSpeech } from "./device";
import { engineTranscribe, EngineError, getEngine, useEngine, type EngineInfo, type EngineSegment } from "./engine";
import { t } from "./i18n";
import { isNative } from "./native";
import { getSettings, useSettings, type Settings, type WorkMode } from "./settings";
import type { Lang, Meeting } from "./types";

/**
 * Who does the work: the Notula engine on a computer, or this iPhone or iPad on its own. The choice
 * only exists inside the app for iPhone and iPad. Anywhere else the engine is the only one.
 */
export type Worker = "engine" | "device";

export const workModeOf = (settings: Pick<Settings, "workMode">): WorkMode => (isNative() ? settings.workMode : "engine");

/** Picks who turns speech into text, or null when neither can right now. */
export function chooseWorker(mode: WorkMode, engine: Pick<EngineInfo, "state" | "whisper">, device: Pick<DeviceSpeech, "state">): Worker | null {
  const engineReady = engine.state === "ready" && engine.whisper;
  const deviceReady = device.state === "ready";
  if (mode !== "device" && engineReady) return "engine";
  if (mode !== "engine" && deviceReady) return "device";
  return null;
}

export const speechWorker = (language: Lang): Worker | null => chooseWorker(workModeOf(getSettings()), getEngine(), deviceSpeech(language));

export function useSpeechWorker(language: Lang): Worker | null {
  const settings = useSettings();
  const engine = useEngine();
  const device = useDeviceSpeech(language);
  return chooseWorker(workModeOf(settings), engine, device);
}

/** Names worth spelling right: the attendees, the chair, and the title. */
export function namesIn(meeting: Pick<Meeting, "attendees" | "organizer" | "title">): string[] {
  const names = [...meeting.attendees.flatMap((attendee) => [attendee.name, attendee.org]), meeting.organizer, meeting.title];
  return [...new Set(names.map((name) => name.trim()).filter(Boolean))].slice(0, 100);
}

/** Speech to text by whoever is available. */
export async function transcribe(audio: Blob, options: DeviceOptions): Promise<{ segments: EngineSegment[]; durationSec: number }> {
  const worker = speechWorker(options.language);
  if (worker === "device") return deviceTranscribe(audio, options);
  if (worker === null && isNative()) {
    throw new EngineError(t("Transkripsi belum siap. Unduh bahasanya di Pengaturan, atau hubungkan mesin di komputer.", "Transcription is not ready. Download the language in Settings, or connect the engine on your computer."), "offline");
  }
  try {
    return await engineTranscribe(audio, options);
  } catch (cause) {
    // The computer went out of reach halfway. This device can take over when the choice is automatic.
    const canTakeOver = cause instanceof EngineError && cause.code === "offline" && workModeOf(getSettings()) === "auto" && deviceSpeech(options.language).state === "ready";
    if (!canTakeOver) throw cause;
    return deviceTranscribe(audio, options);
  }
}
