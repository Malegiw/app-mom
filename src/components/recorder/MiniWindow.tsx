import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { Pause, Play, Square } from "lucide-react";
import { Button } from "@/components/arc/button/button";
import { db } from "@/lib/db";
import { formatClock } from "@/lib/format";
import { t, titleOf } from "@/lib/i18n";
import { LiveLine } from "./LiveLine";
import { MarkButtons } from "./MarkButtons";
import type { Recorder } from "./useRecorder";

interface PictureInPicture {
  requestWindow: (options: { width: number; height: number }) => Promise<Window>;
}

const pictureInPicture = (): PictureInPicture | null =>
  typeof window === "undefined" ? null : ((window as unknown as { documentPictureInPicture?: PictureInPicture }).documentPictureInPicture ?? null);

/** Chrome and Edge on a computer. Phones and tablets have no such window. */
export const canFloat = () => pictureInPicture() !== null;

/** Brings the app's own styles and colors along into the new window. */
function dress(target: Window) {
  for (const node of document.querySelectorAll('style, link[rel="stylesheet"]')) target.document.head.append(node.cloneNode(true));
  const from = document.documentElement;
  const to = target.document.documentElement;
  to.lang = from.lang;
  for (const [name, value] of Object.entries(from.dataset)) to.dataset[name] = value;
  target.document.title = "Notula";
  target.document.body.className = "miniBody";
}

export interface MiniWindow {
  open: boolean;
  show: () => Promise<void>;
  hide: () => void;
  target: Window | null;
}

/** A small window that stays on top of Teams or Zoom while recording. */
export function useMiniWindow(active: boolean): MiniWindow {
  const [target, setTarget] = useState<Window | null>(null);
  const current = useRef<Window | null>(null);

  const show = useCallback(async () => {
    const api = pictureInPicture();
    if (!api || current.current) return;
    try {
      const view = await api.requestWindow({ width: 360, height: 296 });
      dress(view);
      current.current = view;
      view.addEventListener("pagehide", () => {
        current.current = null;
        setTarget(null);
      });
      setTarget(view);
    } catch {
      // The browser only opens it after a tap, or refuses. Recording goes on either way.
    }
  }, []);
  const hide = useCallback(() => current.current?.close(), []);

  // Chrome opens it by itself when the person switches from a recording tab to another one.
  useEffect(() => {
    if (!active || !canFloat() || !("mediaSession" in navigator)) return;
    const action = "enterpictureinpicture" as MediaSessionAction;
    try {
      navigator.mediaSession.setActionHandler(action, () => void show());
    } catch {
      return;
    }
    return () => {
      try {
        navigator.mediaSession.setActionHandler(action, null);
      } catch {
        // Nothing was registered.
      }
    };
  }, [active, show]);

  useEffect(() => {
    if (!active) hide();
  }, [active, hide]);

  return { open: target !== null, show, hide, target };
}

export function MiniRecorder({ mini, recorder }: { mini: MiniWindow; recorder: Recorder }) {
  const meetingId = recorder.meetingId ?? "";
  const meeting = useLiveQuery(() => db.meetings.get(meetingId), [meetingId]);
  if (!mini.target) return null;
  const words = recorder.interim || meeting?.segments.at(-1)?.text || "";
  const paused = recorder.status === "paused";
  return createPortal(
    <div className="mini">
      <div className="miniHead">
        <strong className="timer">{formatClock(recorder.elapsed)}</strong>
        <span className="clip">{paused ? t("Dijeda", "Paused") : (meeting ? titleOf(meeting) : "")}</span>
        <Button size="sm" variant="secondary" onClick={paused ? recorder.resume : recorder.pause} disabled={recorder.status === "saving"} aria-label={paused ? t("Lanjutkan", "Resume") : t("Jeda", "Pause")}>
          {paused ? <Play size={16} strokeWidth={1.75} aria-hidden="true" /> : <Pause size={16} strokeWidth={1.75} aria-hidden="true" />}
        </Button>
        <Button size="sm" className="tone-voice" onClick={() => void recorder.stop()} loading={recorder.status === "saving"}>
          <Square size={14} strokeWidth={2} aria-hidden="true" />
          {t("Selesai", "Finish")}
        </Button>
      </div>
      <LiveLine recorder={recorder} marks={meeting?.marks} height={48} />
      {recorder.trouble ? <p className="miniTrouble">{t("Tidak ada suara yang masuk.", "No sound is coming in.")}</p> : <p className="miniWords">{words.slice(-160)}</p>}
      <MarkButtons recorder={recorder} />
    </div>,
    mini.target.document.body,
  );
}
