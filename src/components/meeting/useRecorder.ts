import { useCallback, useEffect, useRef, useState } from "react";
import { addAsset, addMark, appendLiveSegments, appendLiveText, db, replaceSourceSegments } from "@/lib/db";
import { engineTranscribe } from "@/lib/engine";
import { nowHHMM, todayISO } from "@/lib/format";
import { LiveChunker, type AudioChunk } from "@/lib/liveAudio";
import { isNative, nativeStatus, parseMeta, startNativeRecording, type RecordingMeta } from "@/lib/native";
import { describeCaptureError, extensionForMime, startRecording, type AudioSource, type RecordingSession } from "@/lib/recorder";
import { getSettings } from "@/lib/settings";
import { LiveTranscriber, speechSupported } from "@/lib/speech";
import { fromTimedText } from "@/lib/transcript";
import { uid, type Lang, type MarkKind, type Meeting } from "@/lib/types";

type WakeLockSentinel = { release: () => Promise<void> };

/** Asks the browser to keep the screen on. Not every browser has it, and it can refuse, so failure is quiet. */
async function keepScreenOn(): Promise<WakeLockSentinel | null> {
  try {
    const nav = navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinel> } };
    return (await nav.wakeLock?.request("screen")) ?? null;
  } catch {
    return null;
  }
}

/** How far the live transcript of a running recording has come, so a reloaded page continues there. */
const PROGRESS_KEY = "notula.recording.progress";

function saveProgress(sessionId: string, seconds: number) {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ sessionId, seconds }));
  } catch {
    // Without storage a reloaded page starts the live transcript again from the top.
  }
}

function readProgress(sessionId: string): number {
  try {
    const saved = JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? "null") as { sessionId?: string; seconds?: number } | null;
    return saved?.sessionId === sessionId ? Number(saved.seconds) || 0 : 0;
  } catch {
    return 0;
  }
}

/** Pieces the engine may have waiting before the source is asked to hold back. */
const MAX_IN_FLIGHT = 3;

export type RecorderStatus = "idle" | "starting" | "recording" | "paused" | "saving";

/**
 * How words reach the transcript while recording.
 * "engine": the Notula engine transcribes short pieces with Whisper. Hears everything that is recorded.
 * "browser": the browser's own speech recognition. Hears the microphone only.
 * "off": audio is recorded and transcribed later.
 */
export type LiveMode = "engine" | "browser" | "off";

export interface FinishedRecording {
  meetingId: string;
  sessionId: string;
  /** Whether a live transcript was being written during this recording. */
  transcribed: boolean;
}

interface ActiveRecording {
  session: RecordingSession;
  transcriber: LiveTranscriber | null;
  chunker: LiveChunker | null;
  /** Live pieces still being transcribed by the engine, in order. */
  pending: Promise<void>;
  inFlight: number;
  lastText: string;
  language: Lang;
  mode: LiveMode;
  sessionId: string;
  meetingId: string;
  /** Meeting length before this recording began, so timestamps continue across several recordings. */
  base: number;
  accumulated: number;
  resumedAt: number;
  running: boolean;
  wakeLock: WakeLockSentinel | null;
  /** When the page was last hidden, or 0. Hidden pages may lose the microphone. */
  hiddenAt: number;
  timer: number;
}

export interface Recorder {
  status: RecorderStatus;
  /** Seconds recorded in the current session. */
  elapsed: number;
  /** Words heard but not yet final (browser captions only). */
  interim: string;
  error: string | null;
  /** A problem with the live transcript that does not stop the audio recording. */
  notice: string | null;
  liveMode: LiveMode;
  /** Pieces of audio waiting for the engine to transcribe. */
  backlog: number;
  start: (options: { source: AudioSource; live: LiveMode }) => Promise<void>;
  pause: () => void;
  resume: () => void;
  stop: () => Promise<void>;
  level: () => number;
  /** Flags the current moment, so it can be found later and weighs more in the minutes. */
  mark: (kind: MarkKind) => Promise<void>;
  /** Why no sound is coming in right now, or null when all is well. */
  trouble: "interrupted" | "muted" | null;
  /** Progress of the closing pass over the whole recording, 0 to 100, or null when it is not running. */
  refining: number | null;
}

/** Length of a recording so far. The app for iPhone and iPad keeps its own, more reliable count. */
function secondsOf(rec: ActiveRecording): number {
  return rec.session.seconds?.() ?? rec.accumulated + (rec.running ? (performance.now() - rec.resumedAt) / 1000 : 0);
}

/**
 * Owns one recording at a time for a meeting. It lives above the tabs so a recording keeps running
 * while the person looks at minutes, attendees, or pictures.
 */
export function useRecorder(meeting: Meeting | undefined, onFinished?: (recording: FinishedRecording) => void): Recorder {
  const [status, setStatus] = useState<RecorderStatus>("idle");
  const [elapsed, setElapsed] = useState(0);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [liveMode, setLiveMode] = useState<LiveMode>("off");
  const [backlog, setBacklog] = useState(0);
  const [trouble, setTrouble] = useState<Recorder["trouble"]>(null);
  const [refining, setRefining] = useState<number | null>(null);
  const active = useRef<ActiveRecording | null>(null);
  const finished = useRef(onFinished);
  finished.current = onFinished;
  const mounted = useRef(true);
  const stopRef = useRef<() => Promise<void>>(async () => undefined);

  const seconds = () => (active.current ? secondsOf(active.current) : 0);

  /** Sends one piece to the engine. Pieces are handled one after another so the text stays in order. */
  const transcribeChunk = (rec: ActiveRecording, chunk: AudioChunk) => {
    setBacklog((count) => count + 1);
    rec.inFlight += 1;
    rec.pending = rec.pending.then(async () => {
      try {
        const result = await engineTranscribe(chunk.wav, { language: rec.language, prompt: rec.lastText, wav16k: true });
        const items = result.segments.map((segment) => ({ start: rec.base + chunk.startSec + segment.start, text: segment.text }));
        if (items.length > 0) {
          rec.lastText = `${rec.lastText} ${items.map((item) => item.text).join(" ")}`.slice(-300);
          await appendLiveSegments(rec.meetingId, rec.sessionId, items);
        }
        if (isNative()) saveProgress(rec.sessionId, chunk.endSec);
      } catch (cause) {
        if (mounted.current) setNotice(cause instanceof Error ? cause.message : "Transkrip langsung terputus. Rekaman audio tetap berjalan.");
      } finally {
        rec.inFlight -= 1;
        if (mounted.current) setBacklog((count) => Math.max(0, count - 1));
      }
    });
  };

  /**
   * Reads the finished recording once more as a whole. Whisper is more accurate with the full
   * conversation in view than with short live pieces, and one pass catches up on whatever the live
   * transcript missed. A transcript the person already corrected is left alone.
   */
  const refine = async (rec: ActiveRecording, blob: Blob): Promise<boolean> => {
    if (rec.mode !== "engine" || blob.size === 0 || !getSettings().refineTranscript) return false;
    const before = await db.meetings.get(rec.meetingId);
    if (before?.segments.some((segment) => segment.source === rec.sessionId && segment.edited)) return false;
    if (mounted.current) setRefining(0);
    try {
      const result = await engineTranscribe(blob, {
        language: rec.language,
        onProgress: (progress) => {
          if (mounted.current && progress.stage === "transcribe") setRefining(progress.percent);
        },
      });
      const segments = fromTimedText(result.segments, rec.base);
      if (segments.length === 0) return false;
      // Live pieces still on their way must land first, or they would be added next to the new text.
      await rec.pending;
      const now = await db.meetings.get(rec.meetingId);
      if (now?.segments.some((segment) => segment.source === rec.sessionId && segment.edited)) return true;
      await replaceSourceSegments(rec.meetingId, rec.sessionId, segments, rec.base + result.durationSec);
      return true;
    } catch {
      return false;
    } finally {
      if (mounted.current) setRefining(null);
    }
  };

  const finish = useCallback(async (announce: boolean) => {
    const rec = active.current;
    if (!rec) return;
    active.current = null;
    window.clearInterval(rec.timer);
    rec.transcriber?.stop();
    const clock = secondsOf(rec);
    void rec.wakeLock?.release().catch(() => undefined);
    const blob = await rec.session.stop();
    const total = rec.session.seconds?.() ?? clock;
    // The sound itself is saved before anything else happens to it.
    if (blob.size > 0) {
      await addAsset({
        meetingId: rec.meetingId,
        kind: "audio",
        name: `Rekaman ${todayISO()} ${nowHHMM().replace(":", ".")}.${extensionForMime(rec.session.mime)}`,
        mime: rec.session.mime,
        blob,
        caption: "",
        width: 0,
        height: 0,
        sessionId: rec.sessionId,
        offsetSec: rec.base,
      });
    }
    await db.meetings.update(rec.meetingId, { durationSec: Math.round(rec.base + total), endTime: nowHHMM(), updatedAt: Date.now() });
    if (!(await refine(rec, blob))) {
      // The tail of the recording is still on its way: send it, then wait for every piece to come back.
      await rec.session.drain?.();
      rec.chunker?.flush();
    }
    await rec.pending;
    await rec.session.release?.().catch(() => undefined);
    if (announce) finished.current?.({ meetingId: rec.meetingId, sessionId: rec.sessionId, transcribed: rec.mode !== "off" });
  }, []);

  /** Marks a recording as the running one and keeps its clock on screen. */
  const run = (rec: ActiveRecording) => {
    rec.resumedAt = performance.now();
    rec.running = true;
    rec.timer = window.setInterval(() => {
      setElapsed(seconds());
      setTrouble(rec.running ? (rec.session.trouble?.() ?? null) : null);
      // After a long time minimized there is a stretch to catch up on, which goes faster in longer pieces.
      if ((rec.session.backlogSeconds?.() ?? 0) > 60) rec.chunker?.setLimits(40, 60);
      else rec.chunker?.setLimits(7, 15);
    }, 250);
    active.current = rec;
  };

  const start = useCallback<Recorder["start"]>(
    async ({ source, live }) => {
      if (!meeting || active.current || status !== "idle") return;
      setError(null);
      setNotice(null);
      setInterim("");
      setElapsed(0);
      setBacklog(0);
      setStatus("starting");

      const sessionId = uid();
      const meetingId = meeting.id;
      const base = meeting.durationSec;
      // The browser's captions only hear the microphone, so they make no sense for shared sound alone.
      const mode: LiveMode = live === "browser" && (source === "system" || !speechSupported()) ? "off" : live;

      // Speech recognition must start inside the tap that asked for it, so it begins before the
      // microphone prompt resolves. Captions that arrive early are stamped from zero.
      let transcriber: LiveTranscriber | null = null;
      if (mode === "browser") {
        transcriber = new LiveTranscriber(meeting.language, {
          onFinal: (text) => void appendLiveText(meetingId, sessionId, text, base + seconds()),
          onInterim: setInterim,
          onError: setNotice,
        });
        transcriber.start();
      }
      setLiveMode(mode);

      // The record is created before the audio starts so the chunker has somewhere to send its pieces.
      const rec: ActiveRecording = {
        session: undefined as unknown as RecordingSession,
        transcriber,
        chunker: null,
        pending: Promise.resolve(),
        inFlight: 0,
        lastText: "",
        language: meeting.language,
        mode,
        sessionId,
        meetingId,
        base,
        accumulated: 0,
        resumedAt: 0,
        running: false,
        wakeLock: null,
        hiddenAt: 0,
        timer: 0,
      };

      try {
        let chunker: LiveChunker | null = null;
        const hooks = {
          onPcm: mode === "engine" ? (frame: Float32Array) => chunker?.push(frame) : undefined,
          onEnded: () => void stopRef.current(),
          busy: () => rec.inFlight >= MAX_IN_FLIGHT,
        };
        const meta: RecordingMeta = { meetingId, sessionId, base, language: meeting.language, mode, startedAt: Date.now() };
        const session = isNative() ? await startNativeRecording({ ...hooks, id: sessionId, meta }) : await startRecording(source, hooks);
        if (mode === "engine") chunker = new LiveChunker(session.sampleRate, (chunk) => transcribeChunk(rec, chunk));
        // Keeps a phone or tablet from sleeping mid-meeting. The app for iPhone and iPad does not need it.
        rec.wakeLock = isNative() ? null : await keepScreenOn();
        rec.session = session;
        rec.chunker = chunker;
        run(rec);
        setStatus("recording");
      } catch (cause) {
        transcriber?.stop();
        setLiveMode("off");
        setError(describeCaptureError(cause));
        setStatus("idle");
      }
    },
    // transcribeChunk only touches refs and stable setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [meeting, status],
  );

  // iOS can clear the page from memory while Notula is minimized. The app goes on recording, so when
  // the page comes back it takes the same recording up again.
  const meetingId = meeting?.id;
  useEffect(() => {
    if (!isNative() || !meetingId) return;
    let cancelled = false;
    void (async () => {
      const running = await nativeStatus().catch(() => null);
      if (!running || running.state === "idle" || cancelled || active.current) return;
      const meta = parseMeta(running.meta);
      if (!meta || meta.meetingId !== meetingId || meta.sessionId !== running.id) return;
      const mode: LiveMode = meta.mode === "engine" ? "engine" : "off";
      const from = readProgress(meta.sessionId);
      const rec: ActiveRecording = {
        session: undefined as unknown as RecordingSession,
        transcriber: null,
        chunker: null,
        pending: Promise.resolve(),
        inFlight: 0,
        lastText: "",
        language: meta.language === "en" ? "en" : "id",
        mode,
        sessionId: meta.sessionId,
        meetingId: meta.meetingId,
        base: meta.base,
        accumulated: 0,
        resumedAt: 0,
        running: false,
        wakeLock: null,
        hiddenAt: 0,
        timer: 0,
      };
      let chunker: LiveChunker | null = null;
      const session = await startNativeRecording({
        id: running.id,
        meta,
        adoptFrom: from,
        onPcm: mode === "engine" ? (frame) => chunker?.push(frame) : undefined,
        busy: () => rec.inFlight >= MAX_IN_FLIGHT,
      }).catch(() => null);
      if (!session || cancelled || active.current) return;
      if (mode === "engine") chunker = new LiveChunker(session.sampleRate, (chunk) => transcribeChunk(rec, chunk), { startSeconds: from });
      rec.session = session;
      rec.chunker = chunker;
      run(rec);
      if (running.state === "paused") rec.running = false;
      setLiveMode(mode);
      setElapsed(seconds());
      setStatus(running.state === "paused" ? "paused" : "recording");
    })();
    return () => {
      cancelled = true;
    };
    // Runs once per meeting. The helpers only touch refs and stable setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetingId]);

  const mark = useCallback(async (kind: MarkKind) => {
    const rec = active.current;
    if (!rec) return;
    await addMark(rec.meetingId, { at: Math.max(0, Math.round(rec.base + secondsOf(rec))), kind, sessionId: rec.sessionId });
  }, []);

  const pause = useCallback(() => {
    const rec = active.current;
    if (!rec || !rec.running) return;
    rec.accumulated += (performance.now() - rec.resumedAt) / 1000;
    rec.running = false;
    rec.session.pause();
    rec.transcriber?.stop();
    setInterim("");
    setStatus("paused");
  }, []);

  const resume = useCallback(() => {
    const rec = active.current;
    if (!rec || rec.running) return;
    rec.resumedAt = performance.now();
    rec.running = true;
    rec.session.resume();
    rec.transcriber?.start();
    setStatus("recording");
  }, []);

  const stop = useCallback(async () => {
    if (!active.current) return;
    setStatus("saving");
    setInterim("");
    try {
      await finish(true);
    } catch {
      setError("Rekaman gagal disimpan. Transkrip yang sudah tercatat tetap aman.");
    } finally {
      setElapsed(0);
      setTrouble(null);
      setLiveMode("off");
      setStatus("idle");
    }
  }, [finish]);
  stopRef.current = stop;

  // Leaving the meeting page ends the recording and keeps what was captured.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      void finish(false);
    };
  }, [finish]);

  // The browser lets go of the screen lock whenever the page is hidden. Take it again on return, and
  // say so if the page was away long enough that the microphone may have been cut.
  useEffect(() => {
    if (status !== "recording" && status !== "paused") return;
    const onVisibility = () => {
      const rec = active.current;
      // The app for iPhone and iPad records on its own, so being minimized costs nothing there.
      if (!rec || isNative()) return;
      if (document.visibilityState === "hidden") {
        rec.hiddenAt = performance.now();
        return;
      }
      void keepScreenOn().then((lock) => {
        void rec.wakeLock?.release().catch(() => undefined);
        rec.wakeLock = lock;
      });
      const awayMs = rec.hiddenAt ? performance.now() - rec.hiddenAt : 0;
      rec.hiddenAt = 0;
      if (rec.running && awayMs > 3000) {
        setNotice("Notula sempat berada di latar belakang, jadi rekaman mungkin terpotong selama itu. Biarkan Notula tetap di layar saat merekam.");
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [status]);

  // Closing the tab mid-recording would lose the audio, so ask first.
  useEffect(() => {
    if (status === "idle") return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [status]);

  const level = useCallback(() => (active.current?.running ? active.current.session.level() : 0), []);

  return { status, elapsed, interim, error, notice, liveMode, backlog, start, pause, resume, stop, level, mark, trouble, refining };
}
