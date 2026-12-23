import { useLiveQuery } from "dexie-react-hooks";
import { useLocation, useNavigate } from "react-router-dom";
import { Square } from "lucide-react";
import { Button } from "@/components/arc/button/button";
import { db } from "@/lib/db";
import { formatClock } from "@/lib/format";
import { t, titleOf } from "@/lib/i18n";
import { useRecorder } from "./RecorderProvider";

/** Shows on every page but the recorder's own, so a running recording is never out of sight. */
export function RecordingDock() {
  const { recorder } = useRecorder();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const id = recorder.meetingId;
  const meeting = useLiveQuery(async () => (id ? await db.meetings.get(id) : undefined), [id]);
  const title = meeting ? titleOf(meeting) : "";
  const onScreen = id !== null && pathname === `/rapat/${id}` && new URLSearchParams(search).get("tab") === "transkrip";
  if (!id || recorder.status === "idle" || recorder.status === "starting" || onScreen) return null;
  const paused = recorder.status === "paused";
  return (
    <div className="dock" role="region" aria-label={t("Rekaman yang sedang berjalan", "Recording in progress")}>
      <span className={paused ? "recDot paused" : "recDot"} aria-hidden="true" />
      <strong className="timer">{formatClock(recorder.elapsed)}</strong>
      <span className="grow clip">{recorder.trouble ? t("Tidak ada suara yang masuk", "No sound is coming in") : paused ? t("Dijeda", "Paused") : title}</span>
      <Button size="sm" variant="secondary" onClick={() => navigate(`/rapat/${id}?tab=transkrip`)}>
        {t("Buka", "Open")}
      </Button>
      <Button size="sm" className="tone-voice" onClick={() => void recorder.stop()} loading={recorder.status === "saving"}>
        <Square size={14} strokeWidth={2} aria-hidden="true" />
        {t("Selesai", "Finish")}
      </Button>
    </div>
  );
}
