import { tapPcm } from "./liveAudio";
import { isNative } from "./native";
import { t } from "./i18n";

/**
 * Audio capture.
 * "mic" records the room through the microphone: in-person meetings, or a call playing on speakers.
 * "online" also captures the sound of a shared tab, window, or screen (Teams, Zoom, Meet, YouTube)
 * and mixes it with the microphone, so both sides of a call are on the recording.
 * "system" captures only that shared sound, for listening to a video or webinar without the room.
 * The last two need a desktop browser.
 */
export type AudioSource = "mic" | "online" | "system";

export interface RecordingOptions {
  /** Receives the raw mixed samples as they arrive, for live transcription. */
  onPcm?: (frame: Float32Array) => void;
  /** Called when the person ends the share from the browser's own "stop sharing" control. */
  onEnded?: () => void;
  /** True while earlier samples are still being worked through. Lets a source hold back. */
  busy?: () => boolean;
  /** Receives the encoded recording piece by piece while it is being made, for safekeeping. */
  onPiece?: (piece: Blob, seconds: number, mime: string) => void;
}

export interface RecordingSession {
  /** Live input level, 0 to 1, for the meter. */
  level: () => number;
  /** Sample rate of the frames passed to `onPcm`. */
  sampleRate: number;
  pause: () => void;
  resume: () => void;
  stop: () => Promise<Blob>;
  cancel: () => void;
  mime: string;
  /** Seconds actually recorded, when the source keeps its own clock. */
  seconds?: () => number;
  /** Something is keeping sound out: another app has the microphone, or only silence arrives. */
  trouble?: () => "interrupted" | "muted" | null;
  /** Recorded sound that `onPcm` has not received yet, in seconds. */
  backlogSeconds?: () => number;
  /** After `stop`, hands over the samples that `onPcm` has not received yet. */
  drain?: () => Promise<void>;
  /** Frees the source's own copy once the recording is saved. */
  release?: () => Promise<void>;
  /** Called when the page is on screen again, to restart sound the browser had put on hold. */
  revive?: () => void;
}

/** Encoded sound is handed over for safekeeping once this many seconds have gathered. */
const PIECE_SECONDS = 5;

export const canRecord = () =>
  isNative() ||
  (typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined");

export const canCaptureOnlineAudio = () =>
  !isNative() && canRecord() && typeof navigator.mediaDevices.getDisplayMedia === "function" && !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

function pickMime(): string {
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

export function describeCaptureError(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return t("Izin ditolak. Izinkan mikrofon (dan berbagi layar bila mendengarkan rapat online) untuk situs ini, lalu coba lagi.", "Permission was refused. Allow the microphone (and screen sharing, for online meetings) for this site, then try again.");
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") return t("Mikrofon tidak ditemukan di perangkat ini.", "No microphone was found on this device.");
  if (name === "NotReadableError") return t("Mikrofon sedang dipakai aplikasi lain. Tutup aplikasi itu, lalu coba lagi.", "Another app is using the microphone. Close it, then try again.");
  if (error instanceof Error && error.message) return error.message;
  return t("Perekaman tidak bisa dimulai di perangkat ini.", "Recording could not start on this device.");
}

/** Asks the browser for the sound of a tab, window, or screen. */
async function captureSharedAudio(): Promise<MediaStream> {
  // The hints ask Chrome to offer system sound for windows and screens, not just tabs. Browsers that
  // do not know a hint ignore it.
  const options = {
    video: { frameRate: 1 },
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false },
    systemAudio: "include",
    windowAudio: "system",
    selfBrowserSurface: "exclude",
  } as DisplayMediaStreamOptions;
  const display = await navigator.mediaDevices.getDisplayMedia(options);
  if (display.getAudioTracks().length === 0) {
    display.getTracks().forEach((track) => track.stop());
    throw new Error(t('Suaranya tidak ikut dibagikan. Ulangi, lalu nyalakan "Bagikan audio" pada dialog berbagi. Untuk aplikasi Teams atau Zoom, pilih Seluruh layar.', 'The sound was not shared. Try again and turn on "Share audio" in the sharing dialog. For the Teams or Zoom app, choose Entire screen.'));
  }
  return display;
}

export async function startRecording(source: AudioSource, options: RecordingOptions = {}): Promise<RecordingSession> {
  if (!canRecord()) throw new Error(t("Browser ini belum mendukung perekaman audio.", "This browser does not support audio recording yet."));

  const streams: MediaStream[] = [];
  const stopAll = () => streams.forEach((stream) => stream.getTracks().forEach((track) => track.stop()));

  try {
    const inputs: MediaStream[] = [];
    let microphone: MediaStreamTrack | null = null;
    if (source !== "mic") {
      const display = await captureSharedAudio();
      streams.push(display);
      // The picture is not used, but its track stays alive: ending it can end the shared sound with it.
      display.getAudioTracks().forEach((track) => track.addEventListener("ended", () => options.onEnded?.(), { once: true }));
      inputs.push(new MediaStream(display.getAudioTracks()));
    }
    if (source !== "system") {
      const mic = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      streams.push(mic);
      microphone = mic.getAudioTracks()[0] ?? null;
      inputs.push(mic);
    }

    const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const context = new AudioCtx();
    if (context.state === "suspended") await context.resume();
    const destination = context.createMediaStreamDestination();
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;

    const nodes = inputs.map((stream) => context.createMediaStreamSource(stream));
    for (const node of nodes) {
      node.connect(destination);
      node.connect(analyser);
    }
    const untap = options.onPcm ? await tapPcm(context, nodes, options.onPcm) : null;

    const mime = pickMime();
    const recorder = new MediaRecorder(destination.stream, mime ? { mimeType: mime, audioBitsPerSecond: 64_000 } : undefined);
    const type = () => recorder.mimeType || mime || "audio/webm";
    const chunks: Blob[] = [];
    // The audio clock only runs while sound is really being processed, so it is the honest length.
    const startedAt = context.currentTime;
    const seconds = () => Math.max(0, context.currentTime - startedAt);
    let unsaved: Blob[] = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size === 0) return;
      chunks.push(event.data);
      if (!options.onPiece) return;
      unsaved.push(event.data);
      if (unsaved.length < PIECE_SECONDS) return;
      options.onPiece(new Blob(unsaved, { type: type() }), seconds(), type());
      unsaved = [];
    };
    recorder.start(1000);
    let paused = false;

    const samples = new Uint8Array(analyser.fftSize);
    const teardown = () => {
      untap?.();
      stopAll();
      void context.close().catch(() => undefined);
    };

    return {
      mime: type(),
      sampleRate: context.sampleRate,
      seconds,
      trouble: () => {
        if (paused) return null;
        if (context.state !== "running" || microphone?.readyState === "ended") return "interrupted";
        return microphone?.muted ? "muted" : null;
      },
      revive: () => {
        if (!paused && context.state !== "running") void context.resume().catch(() => undefined);
      },
      level: () => {
        analyser.getByteTimeDomainData(samples);
        let peak = 0;
        for (const sample of samples) peak = Math.max(peak, Math.abs(sample - 128));
        return Math.min(1, peak / 96);
      },
      pause: () => {
        paused = true;
        if (recorder.state === "recording") recorder.pause();
        void context.suspend();
      },
      resume: () => {
        paused = false;
        void context.resume();
        if (recorder.state === "paused") recorder.resume();
      },
      stop: () =>
        new Promise<Blob>((resolve) => {
          const finish = () => {
            teardown();
            resolve(new Blob(chunks, { type: type() }));
          };
          if (recorder.state === "inactive") {
            finish();
          } else {
            recorder.onstop = finish;
            recorder.stop();
          }
        }),
      cancel: () => {
        recorder.onstop = null;
        if (recorder.state !== "inactive") recorder.stop();
        teardown();
      },
    };
  } catch (error) {
    stopAll();
    throw error;
  }
}

export function extensionForMime(mime: string): string {
  if (mime.includes("mp4")) return "m4a";
  if (mime.includes("ogg")) return "ogg";
  if (mime.includes("mpeg")) return "mp3";
  if (mime.includes("wav")) return "wav";
  return "webm";
}
