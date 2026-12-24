import { useSyncExternalStore } from "react";
import { holdPage } from "./activity";
import { extractAudio, isVideoFile } from "./audioExtract";
import { addAsset, appendSegments, db, editMeeting, replaceSourceSegments } from "./db";
import { isNative } from "./native";
import { getSettings } from "./settings";
import { transcribeAudio } from "./stt";
import { namesIn, speechWorker, transcribe } from "./transcribe";
import { docxToText, fromTimedText, lastTimestamp, parseTranscript } from "./transcript";
import { uid, type Asset, type Lang, type Meeting, type MeetingVideo, type Segment } from "./types";
import { t } from "./i18n";
import { mergeVideoSegments, type VideoTranscript } from "./youtube";

/**
 * Imports live here, outside any screen, so changing tabs or opening another page never stops one.
 * A job keeps running until it finishes, fails, or the person cancels it.
 */

export interface ImportJob {
  id: string;
  meetingId: string;
  name: string;
  size: number;
  status: "working" | "done" | "failed" | "cancelled";
  /** What is happening right now, in words. */
  step: string;
  percent: number;
  error?: string;
  /** Size of the audio that was kept, when a video was reduced to its sound. */
  keptBytes?: number;
}

export interface ImportOptions {
  language: Lang;
  /** Reduce videos to their audio track before upload and storage. */
  audioOnly: boolean;
}

let jobs: ImportJob[] = [];
const listeners = new Set<() => void>();
const controllers = new Map<string, AbortController>();

function emit(next: ImportJob[]) {
  jobs = next;
  listeners.forEach((listener) => listener());
}

function patch(id: string, change: Partial<ImportJob>) {
  emit(jobs.map((job) => (job.id === id && job.status === "working" ? { ...job, ...change } : job)));
}

export function useImportJobs(meetingId: string): ImportJob[] {
  const all = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => jobs,
    () => jobs,
  );
  return all.filter((job) => job.meetingId === meetingId);
}

export function cancelImport(id: string) {
  controllers.get(id)?.abort();
}

export function clearImport(id: string) {
  emit(jobs.filter((job) => job.id !== id));
}

export function startImport(meetingId: string, file: File, options: ImportOptions): string {
  const id = uid();
  const controller = new AbortController();
  controllers.set(id, controller);
  const release = holdPage();
  emit([...jobs, { id, meetingId, name: file.name, size: file.size, status: "working", step: t("Menyiapkan berkas", "Preparing the file"), percent: 2 }]);
  void run(id, meetingId, file, options, controller.signal)
    .then(() => emit(jobs.map((job) => (job.id === id && job.status === "working" ? { ...job, status: "done", step: t("Selesai", "Done"), percent: 100 } : job))))
    .catch((error: unknown) => {
      const cancelled = controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError");
      emit(
        jobs.map((job) =>
          job.id === id ? { ...job, status: cancelled ? "cancelled" : "failed", step: cancelled ? t("Dibatalkan", "Cancelled") : t("Gagal", "Failed"), error: cancelled ? undefined : error instanceof Error ? error.message : t("Impor gagal.", "The import failed.") } : job,
        ),
      );
    })
    .finally(() => {
      controllers.delete(id);
      release();
    });
  return id;
}

/**
 * Where an import begins on the meeting's clock. The first one starts at zero; later ones continue
 * after what is already there, so every time in the transcript points to one moment only.
 */
async function startOf(meetingId: string): Promise<number> {
  const meeting = await db.meetings.get(meetingId);
  if (!meeting) return 0;
  const timed = meeting.segments.some((segment) => segment.start !== null);
  const recorded = await db.assets.where("meetingId").equals(meetingId).filter((asset) => asset.kind === "audio").count();
  return timed || recorded > 0 ? Math.max(meeting.durationSec, lastTimestamp(meeting.segments)) : 0;
}

const shift = (segments: Segment[], by: number): Segment[] => (by === 0 ? segments : segments.map((segment) => (segment.start === null ? segment : { ...segment, start: segment.start + by })));

/** Adds a ready-made transcript after whatever the meeting already holds. */
export async function addTranscript(meetingId: string, segments: Segment[]): Promise<void> {
  const shifted = shift(segments, await startOf(meetingId));
  await appendSegments(meetingId, shifted, lastTimestamp(shifted));
}

/** True once words from this video are in the transcript. */
export const videoHasWords = (meeting: Pick<Meeting, "segments">, video: MeetingVideo) => meeting.segments.some((segment) => segment.source === video.source);

/**
 * Remembers which video the person is about to copy from. iOS may close Notula while they are in
 * Safari, so the link has to be in the meeting before they leave. A link that never brought any words
 * makes way for the new one.
 */
export async function rememberVideo(meetingId: string, videoId: string): Promise<void> {
  await editMeeting(meetingId, (meeting) => {
    const videos = (meeting.videos ?? []).filter((video) => video.id === videoId || videoHasWords(meeting, video));
    if (!videos.some((video) => video.id === videoId)) videos.push({ id: videoId, source: uid(), offsetSec: 0 });
    meeting.videos = videos;
  });
}

/** Adds the copied transcript of a video to the meeting, in one paste or in several parts. */
export async function addVideoTranscript(meetingId: string, videoId: string, { segments, until }: VideoTranscript): Promise<void> {
  await rememberVideo(meetingId, videoId);
  const start = await startOf(meetingId);
  await editMeeting(meetingId, (meeting) => {
    const video = meeting.videos?.find((item) => item.id === videoId);
    if (!video) return;
    if (!videoHasWords(meeting, video)) video.offsetSec = start;
    meeting.segments = mergeVideoSegments(meeting.segments, shift(segments, video.offsetSec), video.source);
    meeting.durationSec = Math.max(meeting.durationSec, Math.round(video.offsetSec + until));
  });
}

async function run(id: string, meetingId: string, file: File, options: ImportOptions, signal: AbortSignal): Promise<void> {
  const name = file.name.toLowerCase();

  if (/\.(vtt|srt|txt|md)$/.test(name) || file.type.startsWith("text/")) {
    const segments = parseTranscript(await file.text());
    if (segments.length === 0) throw new Error(t("Berkas ini tidak berisi teks yang bisa dibaca.", "This file holds no readable text."));
    await addTranscript(meetingId, segments);
    return;
  }

  if (name.endsWith(".docx")) {
    const segments = parseTranscript(await docxToText(await file.arrayBuffer()), { nameOnOwnLine: true });
    if (segments.length === 0) throw new Error(t("Dokumen ini tidak berisi teks yang bisa dibaca.", "This document holds no readable text."));
    await addTranscript(meetingId, segments);
    return;
  }

  const isMedia = file.type.startsWith("audio/") || file.type.startsWith("video/") || /\.(mp3|m4a|wav|mp4|m4v|webm|ogg|mov|mkv|aac|flac)$/.test(name);
  if (!isMedia) throw new Error(t("Jenis berkas ini belum didukung.", "This type of file is not supported yet."));

  // Step 1: a video becomes its sound alone, which is a small fraction of the size.
  let source: Blob = file;
  let sourceName = file.name;
  let sourceMime = file.type || "audio/mpeg";
  let keptBytes: number | undefined;
  if (options.audioOnly && isVideoFile(file)) {
    patch(id, { step: t("Mengambil audio dari video", "Taking the audio out of the video"), percent: 3 });
    const extracted = await extractAudio(file, { signal, onProgress: (fraction) => patch(id, { percent: 3 + Math.round(fraction * 22) }) });
    if (extracted) {
      source = extracted.blob;
      sourceName = extracted.name;
      sourceMime = extracted.mime;
      keptBytes = extracted.blob.size;
      patch(id, { keptBytes });
    } else {
      patch(id, { step: t("Browser ini tidak bisa memisahkan audio, memakai berkas aslinya", "This browser cannot separate the audio, using the original file") });
    }
  }
  if (signal.aborted) throw new DOMException(t("Dibatalkan", "Cancelled"), "AbortError");

  const base = await startOf(meetingId);
  const keep = (): Promise<Asset> => addAsset({ meetingId, kind: "audio", name: sourceName, mime: sourceMime, blob: source, caption: "", width: 0, height: 0, offsetSec: base });

  // Step 2: speech to text.
  let segments: Segment[];
  let durationSec: number;
  try {
    const worker = speechWorker(options.language);
    if (worker) {
      const preparing = worker === "engine" ? t("Menyiapkan audio di mesin", "Preparing the audio on the engine") : t("Menyiapkan audio", "Preparing the audio");
      patch(id, { step: worker === "engine" ? t("Mengirim ke mesin", "Sending to the engine") : preparing, percent: 26 });
      const meeting = await db.meetings.get(meetingId);
      const result = await transcribe(source, {
        language: options.language,
        names: meeting ? namesIn(meeting) : [],
        signal,
        onProgress: (progress) => patch(id, progress.stage === "transcribe" ? { step: t("Mengubah suara menjadi teks", "Turning speech into text"), percent: 30 + Math.round(progress.percent * 0.65) } : { step: preparing, percent: 28 }),
      });
      segments = fromTimedText(result.segments, base);
      durationSec = result.durationSec;
    } else {
      const apiKey = getSettings().elevenLabsKey;
      if (!apiKey) {
        throw new Error(
          isNative()
            ? t("Bahasa transkripsi belum diunduh di perangkat ini. Unduh di Pengaturan.", "The transcription language is not on this device yet. Download it in Settings.")
            : t("Mesin Notula belum terhubung, jadi suaranya belum bisa diubah menjadi teks.", "The Notula engine is not connected, so the sound cannot be turned into text yet."),
        );
      }
      patch(id, { step: t("Mengubah suara menjadi teks", "Turning speech into text"), percent: 30 });
      const result = await transcribeAudio(source, { apiKey, language: options.language, fileName: sourceName, signal });
      segments = shift(result.segments, base);
      durationSec = result.durationSec;
    }
  } catch (cause) {
    if (signal.aborted) throw cause;
    // The sound is worth keeping even when it cannot be read yet: it can be transcribed later with one tap.
    await keep();
    const reason = cause instanceof Error ? cause.message : t("Transkripsi gagal.", "Transcription failed.");
    throw new Error(`${reason} ${t("Audionya sudah disimpan di rapat ini dan bisa ditranskripsikan nanti.", "The audio is saved in this meeting and can be transcribed later.")}`);
  }
  if (segments.length === 0) throw new Error(t("Tidak ada ucapan yang terdeteksi di berkas ini.", "No speech was found in this file."));

  patch(id, { step: t("Menyimpan", "Saving"), percent: 97 });
  const asset = await keep();
  await replaceSourceSegments(meetingId, asset.id, segments, base + durationSec);
}
