import { useState, type ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { AudioLines, Mic, NotebookText, Plus, Settings } from "lucide-react";
import { Button } from "@/components/arc/button/button";
import { useEngine, type EngineInfo } from "@/lib/engine";
import { t } from "@/lib/i18n";
import { isNative } from "@/lib/native";
import { useSettings } from "@/lib/settings";
import { useSpeechWorker, type Worker } from "@/lib/transcribe";
import { Logo } from "./Logo";
import { NewMeetingDialog } from "./NewMeetingDialog";
import { useRecordNow } from "./recorder/RecorderProvider";
import { RecordingDock } from "./recorder/RecordingDock";

const ICON = { size: 20, strokeWidth: 1.75, "aria-hidden": true } as const;

function engineLine(engine: EngineInfo, worker: Worker | null): string {
  if (worker === "device") return t("Bekerja di perangkat ini", "Working on this device");
  if (isNative() && !worker && engine.state !== "checking") return t("Siapkan transkripsi", "Set up transcription");
  if (engine.state === "ready") return t("Mesin terhubung", "Engine connected");
  if (engine.state === "checking") return t("Mencari mesin", "Looking for the engine");
  if (engine.state === "needs-code") return t("Mesin butuh kode akses", "The engine needs its access code");
  return t("Mesin belum terhubung", "Engine not connected");
}

function Brand({ size }: { size?: number }) {
  return (
    <Link to="/" className="brand">
      <Logo size={size} />
      <span className="brandText">
        Notula
        <small>by YMD</small>
      </span>
    </Link>
  );
}

/** Sidebar on tablets and computers, a top bar with a bottom bar on phones. */
export function AppShell({ children }: { children: ReactNode }) {
  const [creating, setCreating] = useState(false);
  const engine = useEngine();
  const worker = useSpeechWorker(useSettings().language);
  const { recordNow, running } = useRecordNow();
  const recordLabel = running ? t("Buka rekaman", "Open recording") : t("Rekam sekarang", "Record now");

  return (
    <div className="shell">
      <aside className="sidebar">
        <Brand />
        <div className="stack tight">
          <Button className="cta tone-voice" onClick={recordNow}>
            {running ? <AudioLines {...ICON} /> : <Mic {...ICON} />}
            {recordLabel}
          </Button>
          <Button className="cta" variant="secondary" onClick={() => setCreating(true)}>
            <Plus {...ICON} />
            {t("Rapat baru", "New meeting")}
          </Button>
        </div>
        <nav className="nav" aria-label={t("Menu utama", "Main menu")}>
          <NavLink to="/" end className="navLink">
            <NotebookText {...ICON} />
            {t("Rapat", "Meetings")}
          </NavLink>
          <NavLink to="/pengaturan" className="navLink">
            <Settings {...ICON} />
            {t("Pengaturan", "Settings")}
          </NavLink>
        </nav>
        <p className="sidebarFoot">
          <Link to="/pengaturan">{engineLine(engine, worker)}</Link>
          <br />
          {t("Rapat tersimpan di perangkat ini", "Meetings are kept on this device")}
        </p>
      </aside>

      <div className="main">
        <header className="topbar">
          <Brand size={28} />
          <button type="button" className="iconButton" onClick={() => setCreating(true)} aria-label={t("Rapat baru", "New meeting")}>
            <Plus {...ICON} />
          </button>
        </header>
        {children}
      </div>

      <RecordingDock />

      <nav className="bottomNav" aria-label={t("Menu utama", "Main menu")}>
        <NavLink to="/" end className="bottomLink">
          <NotebookText {...ICON} />
          {t("Rapat", "Meetings")}
        </NavLink>
        <button type="button" className="fab" onClick={recordNow} aria-label={recordLabel}>
          {running ? <AudioLines size={24} strokeWidth={1.75} aria-hidden="true" /> : <Mic size={24} strokeWidth={1.75} aria-hidden="true" />}
        </button>
        <NavLink to="/pengaturan" className="bottomLink">
          <Settings {...ICON} />
          {t("Pengaturan", "Settings")}
        </NavLink>
      </nav>

      <NewMeetingDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}
