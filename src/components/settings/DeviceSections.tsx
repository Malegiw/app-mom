import { useEffect, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Alert } from "@/components/arc/alert/alert";
import { Badge } from "@/components/arc/badge/badge";
import { Button } from "@/components/arc/button/button";
import SegmentedControl from "@/components/arc/segmented-control/segmented-control";
import { useToast } from "@/components/Toaster";
import { openShortcuts, SHORTCUT_NAME, stepNames, type StepNames } from "@/lib/claudeApp";
import { downloadDeviceSpeech, refreshDeviceSpeech, useDeviceSpeech } from "@/lib/device";
import { t } from "@/lib/i18n";
import { testClaudeApp } from "@/lib/minutesJobs";
import { saveSettings, type Settings, type WorkMode } from "@/lib/settings";
import type { Lang } from "@/lib/types";
import { Row, Section } from "./parts";

const modeHint = (mode: WorkMode): string =>
  mode === "device"
    ? t("Semuanya dikerjakan di perangkat ini dan aplikasi Claude. Komputer tidak perlu menyala.", "Everything happens on this device and in the Claude app. No computer has to be on.")
    : mode === "engine"
      ? t("Semuanya dikerjakan mesin Notula di komputer Anda.", "Everything is done by the Notula engine on your computer.")
      : t("Memakai komputer bila terjangkau. Bila tidak, perangkat ini bekerja sendiri.", "Uses your computer when it can be reached. Otherwise this device works on its own.");

/** Only inside the app for iPhone and iPad: with or without the computer. */
export function WorkSection({ settings }: { settings: Settings }) {
  const modes: { value: WorkMode; label: string }[] = [
    { value: "auto", label: t("Otomatis", "Automatic") },
    { value: "device", label: t("Perangkat ini", "This device") },
    { value: "engine", label: t("Komputer", "Computer") },
  ];
  return (
    <Section id="cara-kerja" title={t("Cara kerja", "How Notula works")}>
      <div className="group">
        <Row title={t("Transkrip dan notulen dikerjakan oleh", "Transcripts and minutes are made by")} hint={modeHint(settings.workMode)}>
          <SegmentedControl label={t("Cara kerja", "How Notula works")} options={modes} value={settings.workMode} onValueChange={(workMode) => saveSettings({ workMode: workMode as WorkMode })} />
        </Row>
      </div>
      {settings.workMode === "engine" ? null : <DeviceSetup settings={settings} />}
    </Section>
  );
}

function DeviceSetup({ settings }: { settings: Settings }) {
  const [names, setNames] = useState<StepNames | null>(null);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState("");
  const abort = useRef<AbortController | null>(null);
  const notify = useToast();
  const connected = settings.claudeShortcut;

  useEffect(() => {
    void refreshDeviceSpeech("id");
    void refreshDeviceSpeech("en");
    void stepNames().then(setNames);
    return () => abort.current?.abort();
  }, []);

  async function test() {
    const controller = new AbortController();
    abort.current = controller;
    setError("");
    setTesting(true);
    try {
      await testClaudeApp(controller.signal);
      // The steps fold away on success, which can move the row with its badge off the screen.
      notify(t("Aplikasi Claude terhubung", "The Claude app is connected"), t("Notulen sekarang dibuat dengan langganan Anda.", "Minutes are now made with your subscription."));
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : t("Uji sambungan gagal.", "The connection test failed."));
    } finally {
      setTesting(false);
    }
  }

  return (
    <>
      <h3>{t("Di perangkat ini", "On this device")}</h3>
      <div className="group">
        <SpeechRow language="id" title={t("Transkripsi bahasa Indonesia", "Transcription in Indonesian")} />
        <SpeechRow language="en" title={t("Transkripsi bahasa Inggris", "Transcription in English")} />
        <Row
          title={t("Notulen lewat aplikasi Claude", "Minutes through the Claude app")}
          hint={
            connected
              ? t("Memakai langganan Claude Anda, tanpa kunci API.", "Uses your Claude subscription, without an API key.")
              : t("Hubungkan sekali dengan langkah di bawah. Memakai langganan Claude Anda, tanpa kunci API.", "Connect it once with the steps below. Uses your Claude subscription, without an API key.")
          }
        >
          <Badge tone={connected ? "success" : "neutral"}>{connected ? t("Terhubung", "Connected") : t("Belum terhubung", "Not connected")}</Badge>
        </Row>
      </div>
      {error ? (
        <Alert tone="danger" title={t("Aplikasi Claude belum terhubung", "The Claude app is not connected")} onDismiss={() => setError("")}>
          {error}
        </Alert>
      ) : null}
      <details className="fold" open={!connected}>
        <summary>
          <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" />
          {t("Cara menghubungkan aplikasi Claude", "How to connect the Claude app")}
        </summary>
        <div className="stack">
          <ol className="steps">
            <li>{t("Pasang aplikasi Claude dari App Store, lalu masuk dengan akun langganan Anda.", "Install the Claude app from the App Store and sign in with your subscription account.")}</li>
            <li>{t("Ketuk Buka Pintasan. Bila daftar aksi belum tampil, ketuk Edit di kanan atas.", "Tap Open Shortcuts. If the list of actions is not there yet, tap Edit at the top right.")}</li>
            <li>
              {t("Ketik Claude di kolom cari, lalu tambahkan aksi", "Type Claude in the search field, then add the action")} <strong>{names?.get}</strong>.
            </li>
            <li>
              {t("Tambahkan aksi", "Add the action")} <strong>{names?.ask}</strong>. {t("Isi pesannya dengan hasil aksi pertama, lalu matikan pilihan menampilkan jawaban saat dijalankan (Show When Run).", "Use the result of the first action as its message, then turn off Show When Run.")}
            </li>
            <li>
              {t("Tambahkan aksi", "Add the action")} <strong>{names?.save}</strong>. {t("Isinya tersambung sendiri ke jawaban Claude. Bila kosong, ketuk lalu pilih jawaban itu.", "It connects itself to Claude's answer. If it is empty, tap it and choose that answer.")}
            </li>
            <li>
              {t("Terakhir, ketuk nama pintasan di bagian atas dan ganti menjadi", "Last, tap the shortcut's name at the top and change it to")} <strong>{SHORTCUT_NAME}</strong>.
            </li>
            <li>{t("Kembali ke sini dan ketuk Uji sambungan. Bila iOS meminta izin, pilih Selalu Izinkan.", "Come back here and tap Test the connection. If iOS asks for permission, choose Always Allow.")}</li>
          </ol>
          <div className="row">
            <Button variant="secondary" onClick={() => void openShortcuts().catch(() => undefined)}>
              {t("Buka Pintasan", "Open Shortcuts")}
            </Button>
            <Button className="tone-accent" onClick={() => void test()} loading={testing}>
              {t("Uji sambungan", "Test the connection")}
            </Button>
            {testing ? (
              <Button variant="ghost" onClick={() => abort.current?.abort()}>
                {t("Batalkan", "Cancel")}
              </Button>
            ) : null}
          </div>
        </div>
      </details>
      <p className="small">
        {t("Lewat aplikasi Claude, foto di rapat tidak ikut dibaca dan Claude tidak menggambar diagram. Modelnya mengikuti bawaan aplikasi Claude, dan pemakaiannya terhitung di kuota langganan.", "Through the Claude app, photos in the meeting are not read and Claude draws no diagrams. The model is the Claude app's default, and it counts toward your plan's limits.")}
      </p>
    </>
  );
}

function SpeechRow({ language, title }: { language: Lang; title: string }) {
  const speech = useDeviceSpeech(language);
  const hint =
    speech.error ??
    (speech.state === "ready"
      ? t("Bekerja tanpa internet. Suara tidak keluar dari perangkat ini.", "Works without internet. The sound never leaves this device.")
      : speech.state === "missing"
        ? t("Unduh sekali dari Apple. Setelah itu bekerja tanpa internet.", "Download it from Apple once. After that it works without internet.")
        : speech.state === "downloading"
          ? t("Sedang diunduh dari Apple.", "Downloading from Apple.")
          : speech.state === "unsupported"
            ? t("Perlu iOS atau iPadOS 26 ke atas dan aplikasi Notula versi terbaru.", "Needs iOS or iPadOS 26 or later and the latest Notula app.")
            : t("Memeriksa perangkat.", "Checking this device."));
  return (
    <Row title={title} hint={hint}>
      {speech.state === "ready" ? (
        <Badge tone="success">{t("Siap", "Ready")}</Badge>
      ) : speech.state === "missing" ? (
        <Button variant="secondary" size="sm" onClick={() => void downloadDeviceSpeech(language)}>
          {t("Unduh", "Download")}
        </Button>
      ) : speech.state === "downloading" ? (
        <span className="muted nums" role="status">
          {speech.percent}%
        </span>
      ) : speech.state === "unsupported" ? (
        <Badge tone="neutral">{t("Belum bisa", "Unavailable")}</Badge>
      ) : null}
    </Row>
  );
}
