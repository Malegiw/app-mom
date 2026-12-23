import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useEngine } from "@/lib/engine";
import { t, titleOf } from "@/lib/i18n";
import { isNative } from "@/lib/native";
import { completeTranscript, runningMeeting, saveLeftovers, unreadRecordings, type SavedRecording } from "@/lib/recovery";
import type { Asset } from "@/lib/types";
import { useToast } from "./Toaster";

let checked = false;

/** `"Budget review" and 2 more` */
function nameOf(meetings: { title: string }[]): string {
  const more = meetings.length > 1 ? t(` dan ${meetings.length - 1} rapat lain`, ` and ${meetings.length - 1} more`) : "";
  return `"${titleOf(meetings[0])}"${more}`;
}

/** On launch: return to a recording the iPhone and iPad app is still making, and save any that were cut off. */
export function NativeRecovery() {
  const navigate = useNavigate();
  const notify = useToast();
  const engine = useEngine();
  const canRead = engine.state === "ready" && engine.whisper;
  const [unread, setUnread] = useState<Asset[]>([]);

  useEffect(() => {
    if (checked) return;
    checked = true;
    void (async () => {
      const running = isNative() ? await runningMeeting().catch(() => null) : null;
      if (running) navigate(`/rapat/${running}?tab=transkrip`, { replace: true });
      const saved = await saveLeftovers().catch((): SavedRecording[] => []);
      setUnread(await unreadRecordings().catch((): Asset[] => []));
      if (saved.length === 0) return;
      notify(t("Rekaman sebelumnya diselamatkan", "Your earlier recording was saved"), t(`Tersimpan di rapat ${nameOf(saved)}.`, `It is in the meeting ${nameOf(saved)}.`));
    })();
  }, [navigate, notify]);

  // The engine may answer later than the page, so the words are filled in once it does.
  useEffect(() => {
    if (!canRead || unread.length === 0) return;
    setUnread([]);
    void (async () => {
      const complete: { title: string }[] = [];
      for (const audio of unread) {
        // Without an answer from the engine it stays unread, and the next launch tries again.
        const meeting = await completeTranscript(audio).catch(() => null);
        if (meeting) complete.push(meeting);
      }
      if (complete.length > 0) notify(t("Transkrip sudah dilengkapi", "The transcript is complete"), t(`Dari rekaman di rapat ${nameOf(complete)}.`, `From the recording in the meeting ${nameOf(complete)}.`));
    })();
  }, [canRead, unread, notify]);
  return null;
}
