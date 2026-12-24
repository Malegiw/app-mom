import { createContext, useContext, useRef, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useToast } from "@/components/Toaster";
import { createMeeting, db } from "@/lib/db";
import { deviceSpeech, refreshDeviceSpeech } from "@/lib/device";
import { getEngine } from "@/lib/engine";
import { t, titleOf } from "@/lib/i18n";
import { pickProvider, writeMinutes, writesByItself } from "@/lib/minutesJobs";
import { getSettings } from "@/lib/settings";
import { MiniRecorder, useMiniWindow, type MiniWindow } from "./MiniWindow";
import { isNative } from "@/lib/native";
import type { AudioSource } from "@/lib/recorder";
import { speechSupported } from "@/lib/speech";
import { speechWorker } from "@/lib/transcribe";
import type { Lang } from "@/lib/types";
import { useRecorderCore, type FinishedRecording, type LiveMode, type Recorder } from "./useRecorder";

const Context = createContext<{ recorder: Recorder; mini: MiniWindow } | null>(null);

/** One recorder for the whole app, above every page. */
export function RecorderProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const path = useRef(pathname);
  path.current = pathname;
  const notify = useToast();

  // The automatic path: when listening ends and there is a transcript, Claude writes the minutes right away.
  async function finished({ meetingId }: FinishedRecording) {
    const saved = await db.meetings.get(meetingId);
    if (!saved) return;
    const here = path.current === `/rapat/${meetingId}`;
    const settings = getSettings();
    if (!settings.autoMinutes || !writesByItself(pickProvider(getEngine(), settings)) || saved.segments.length === 0) {
      if (!here) notify(t("Rekaman tersimpan", "Recording saved"), titleOf(saved));
      return;
    }
    if (here) navigate(`/rapat/${meetingId}?tab=notulen`, { replace: true });
    else notify(t("Rekaman tersimpan", "Recording saved"), t(`Claude menyusun notulen "${titleOf(saved)}".`, `Claude is writing the minutes of "${titleOf(saved)}".`));
    const written = await writeMinutes(meetingId);
    const ready = written && path.current !== `/rapat/${meetingId}` ? await db.meetings.get(meetingId) : null;
    if (ready) notify(t("Notulen selesai", "Minutes ready"), titleOf(ready));
  }

  const recorder = useRecorderCore((recording) => void finished(recording));
  const active = recorder.status !== "idle" && recorder.status !== "starting";
  const mini = useMiniWindow(active);

  return (
    <Context.Provider value={{ recorder, mini }}>
      {children}
      {mini.open ? <MiniRecorder mini={mini} recorder={recorder} /> : null}
    </Context.Provider>
  );
}

export function useRecorder() {
  const value = useContext(Context);
  if (!value) throw new Error("useRecorder needs a RecorderProvider");
  return value;
}

/**
 * Who turns speech into text while recording. The engine or this device hears whatever is recorded. The browser's
 * own captions hear the microphone only, and do not exist inside the iPhone and iPad app.
 */
export function liveModeFor(source: AudioSource, language: Lang): LiveMode {
  if (speechWorker(language)) return "engine";
  return speechSupported() && source !== "system" && !isNative() ? "browser" : "off";
}

/** One tap from anywhere: a new meeting that is already listening. While recording, it leads back there. */
export function useRecordNow(): { recordNow: () => void; running: boolean } {
  const { recorder } = useRecorder();
  const navigate = useNavigate();
  const busy = useRef(false);
  const running = recorder.meetingId !== null;

  async function begin() {
    if (busy.current) return;
    busy.current = true;
    try {
      const { language, notetaker } = getSettings();
      // Right after launch the app may not have said yet whether this device can transcribe.
      if (deviceSpeech(language).state === "unknown") await refreshDeviceSpeech(language);
      const meeting = await createMeeting({ title: "", platform: "offline", language, notetaker });
      navigate(`/rapat/${meeting.id}?tab=transkrip`);
      await recorder.start(meeting, { source: "mic", live: liveModeFor("mic", language) });
    } finally {
      busy.current = false;
    }
  }

  return { running, recordNow: () => (running ? navigate(`/rapat/${recorder.meetingId}?tab=transkrip`) : void begin()) };
}
