import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Mic, Pause, PictureInPicture2, Play, Square, Upload } from "lucide-react";
import { Alert } from "@/components/arc/alert/alert";
import { Button } from "@/components/arc/button/button";
import { Progress } from "@/components/arc/progress/progress";
import SegmentedControl from "@/components/arc/segmented-control/segmented-control";
import { Select } from "@/components/arc/select/select";
import { Switch } from "@/components/arc/switch/switch";
import { TextShimmer } from "@/components/arc/text-shimmer/text-shimmer";
import { Textarea } from "@/components/arc/textarea/textarea";
import { LiveLine } from "@/components/recorder/LiveLine";
import { MarkButtons } from "@/components/recorder/MarkButtons";
import { canFloat } from "@/components/recorder/MiniWindow";
import { liveModeFor, useRecorder } from "@/components/recorder/RecorderProvider";
import type { Recorder } from "@/components/recorder/useRecorder";
import { useEngine } from "@/lib/engine";
import { formatBytes, formatClock } from "@/lib/format";
import { t } from "@/lib/i18n";
import { addTranscript, cancelImport, clearImport, startImport, useImportJobs } from "@/lib/importJobs";
import { pickProvider, writesByItself } from "@/lib/minutesJobs";
import { isNative } from "@/lib/native";
import { canCaptureOnlineAudio, canRecord, type AudioSource } from "@/lib/recorder";
import { getSettings, saveSettings, useSettings } from "@/lib/settings";
import { useSpeechWorker } from "@/lib/transcribe";
import { parseTranscript } from "@/lib/transcript";
import type { Meeting } from "@/lib/types";
import { YouTubePanel } from "./YouTubePanel";

type Mode = "record" | "import" | "youtube" | "paste";

const ICON = { size: 18, strokeWidth: 1.75, "aria-hidden": true } as const;
const IMPORT_ACCEPT = ".vtt,.srt,.txt,.docx,audio/*,video/*,.mp3,.m4a,.wav,.mp4,.mov,.mkv,.webm,.ogg";

/** Four ways to get words into the transcript: listen now, import a file, copy from YouTube, or paste text. */
export function CapturePanel({ meeting }: { meeting: Meeting }) {
  const { recorder } = useRecorder();
  const [mode, setMode] = useState<Mode>(meeting.videos?.length ? "youtube" : "record");
  const here = recorder.meetingId === meeting.id;
  const modes = [
    { value: "record", label: t("Dengarkan", "Listen") },
    { value: "import", label: t("Impor", "Import") },
    { value: "youtube", label: "YouTube" },
    { value: "paste", label: t("Tempel", "Paste") },
  ];

  return (
    <div className="stack">
      {here ? null : <SegmentedControl label={t("Cara menambah transkrip", "How to add a transcript")} options={modes} value={mode} onValueChange={(value) => setMode(value as Mode)} fullWidth />}
      <RecorderAlerts meeting={meeting} recorder={recorder} />
      {here && recorder.status !== "starting" ? (
        <Recording meeting={meeting} recorder={recorder} />
      ) : here || mode === "record" ? (
        <RecordMode meeting={meeting} recorder={recorder} />
      ) : mode === "import" ? (
        <ImportMode meeting={meeting} />
      ) : mode === "youtube" ? (
        <YouTubePanel meeting={meeting} />
      ) : (
        <PasteMode meeting={meeting} />
      )}
    </div>
  );
}

function RecorderAlerts({ meeting, recorder }: { meeting: Meeting; recorder: Recorder }) {
  if (recorder.about !== meeting.id) return null;
  return (
    <>
      {recorder.error ? (
        <Alert tone="danger" title={t("Belum bisa merekam", "Recording could not start")}>
          {recorder.error}
        </Alert>
      ) : null}
      {recorder.trouble === "interrupted" ? (
        <Alert tone="danger" title={t("Mikrofon diambil aplikasi lain", "Another app took the microphone")}>
          {isNative()
            ? t("Rekaman lanjut sendiri begitu mikrofon dilepas, misalnya setelah telepon selesai.", "Recording continues by itself once the microphone is free again, for example after the call ends.")
            : t("Ketuk Selesai untuk menyimpan yang sudah terekam, lalu mulai lagi. Transkripnya bersambung.", "Tap Finish to save what was recorded, then start again. The transcript continues where it stopped.")}
        </Alert>
      ) : recorder.trouble === "muted" ? (
        <Alert tone="danger" title={t("Tidak ada suara yang masuk", "No sound is coming in")}>
          {t("Mikrofon mungkin dibisukan atau sedang dipakai aplikasi lain, seperti Teams atau Zoom di perangkat ini.", "The microphone may be muted, or another app on this device is using it, such as Teams or Zoom.")}
        </Alert>
      ) : null}
      {recorder.notice ? (
        <Alert tone="warning" title={t("Perlu diperhatikan", "Please note")}>
          {recorder.notice}
        </Alert>
      ) : null}
    </>
  );
}

/** What the person sees during the meeting: time, voice, the last words, and four ways to flag a moment. */
function Recording({ meeting, recorder }: { meeting: Meeting; recorder: Recorder }) {
  const { mini } = useRecorder();
  const engine = useEngine();
  const settings = useSettings();
  const willWrite = settings.autoMinutes && writesByItself(pickProvider(engine, settings));
  const saving = recorder.status === "saving";
  const paused = recorder.status === "paused";
  const words = meeting.segments.slice(-3).filter((segment) => (segment.start ?? 0) >= recorder.base);

  const status = saving
    ? recorder.refining !== null
      ? t("Membaca ulang seluruh rekaman supaya transkripnya lebih tepat.", "Reading the whole recording once more for a more accurate transcript.")
      : recorder.backlog > 0
        ? t("Menyelesaikan transkrip.", "Finishing the transcript.")
        : t("Menyimpan rekaman.", "Saving the recording.")
    : paused
      ? t("Dijeda. Suara tidak direkam.", "Paused. Nothing is being recorded.")
      : recorder.liveMode === "off"
        ? t("Merekam. Suara bisa diubah menjadi teks setelah selesai.", "Recording. The sound can be turned into text afterwards.")
        : t("Mendengarkan. Ucapan muncul di sini beberapa detik setelah terdengar.", "Listening. Words appear here a few seconds after they are spoken.");

  return (
    <div className="recorder">
      <div className="recorderHead">
        <div className="bigTimer" role="timer" aria-label={t("Lama rekaman", "Recording time")}>
          <span className={paused || saving ? "recDot paused" : "recDot"} aria-hidden="true" />
          {formatClock(recorder.elapsed)}
        </div>
        <div className="row">
          {canFloat() && !saving ? (
            <Button variant="secondary" onClick={() => (mini.open ? mini.hide() : void mini.show())} aria-pressed={mini.open}>
              <PictureInPicture2 {...ICON} />
              {t("Jendela mini", "Mini window")}
            </Button>
          ) : null}
          {paused ? (
            <Button variant="secondary" onClick={recorder.resume}>
              <Play {...ICON} />
              {t("Lanjutkan", "Resume")}
            </Button>
          ) : (
            <Button variant="secondary" onClick={recorder.pause} disabled={saving}>
              <Pause {...ICON} />
              {t("Jeda", "Pause")}
            </Button>
          )}
          <Button className="tone-voice" onClick={() => void recorder.stop()} loading={saving}>
            <Square size={16} strokeWidth={2} aria-hidden="true" />
            {willWrite ? t("Selesai dan buat notulen", "Finish and write minutes") : t("Selesai", "Finish")}
          </Button>
        </div>
      </div>

      <LiveLine recorder={recorder} marks={meeting.marks} />
      {/* Above the words, so the buttons stay put while the text grows. */}
      {saving ? null : <MarkButtons recorder={recorder} />}

      {recorder.refining !== null ? <Progress value={recorder.refining} label={status} showValue /> : null}
      {words.length > 0 || recorder.interim ? (
        <div className="heard" aria-live="off">
          {words.map((segment) => (
            <p key={segment.id}>{segment.text}</p>
          ))}
          {recorder.interim ? <p className="muted">{recorder.interim}</p> : null}
        </div>
      ) : recorder.refining === null ? (
        <p className="muted">{status}</p>
      ) : null}

      {saving ? null : (
        <p className="muted small">
          {isNative()
            ? t("Boleh kunci layar atau pindah aplikasi. Rekaman tetap berjalan.", "You can lock the screen or switch apps. Recording continues.")
            : canCaptureOnlineAudio()
              ? t("Boleh pindah ke Teams, Zoom, atau tab lain. Rekaman tetap berjalan selama Notula terbuka.", "You can switch to Teams, Zoom, or another tab. Recording continues while Notula stays open.")
              : t("Biarkan Notula tampil di layar. Di browser HP dan iPad, mikrofon berhenti bila aplikasi diminimalkan.", "Keep Notula on the screen. In a phone or iPad browser the microphone stops once the app is minimized.")}
        </p>
      )}
    </div>
  );
}

function RecordMode({ meeting, recorder }: { meeting: Meeting; recorder: Recorder }) {
  const engine = useEngine();
  const settings = useSettings();
  const sharedAudio = canCaptureOnlineAudio();
  const worker = useSpeechWorker(meeting.language);
  const [source, setSource] = useState<AudioSource>(meeting.platform !== "offline" && sharedAudio ? "online" : "mic");
  const [liveOn, setLiveOn] = useState(true);
  const starting = recorder.status === "starting";

  const possible = liveModeFor(source, meeting.language);
  const browserLive = possible === "browser";
  const liveAvailable = possible !== "off";
  const live = liveOn ? possible : "off";
  const provider = pickProvider(engine, settings);

  if (!canRecord()) {
    return (
      <Alert tone="warning" title={t("Browser ini belum bisa merekam", "This browser cannot record yet")}>
        {t("Buka Notula di Chrome, Edge, atau Safari versi terbaru. Anda tetap bisa mengimpor berkas atau menempel teks.", "Open Notula in a current version of Chrome, Edge, or Safari. You can still import files or paste text.")}
      </Alert>
    );
  }
  if (recorder.meetingId && recorder.meetingId !== meeting.id) {
    return (
      <Alert tone="info" title={t("Rapat lain sedang direkam", "Another meeting is being recorded")}>
        <Link to={`/rapat/${recorder.meetingId}?tab=transkrip`}>{t("Buka rapat itu", "Open that meeting")}</Link> {t("dan selesaikan dulu rekamannya.", "and finish its recording first.")}
      </Alert>
    );
  }

  const sources = [
    { value: "mic", label: t("Mikrofon perangkat ini", "This device's microphone") },
    ...(sharedAudio
      ? [
          { value: "online", label: t("Suara komputer dan mikrofon (Teams, Zoom, Meet)", "Computer sound and microphone (Teams, Zoom, Meet)") },
          { value: "system", label: t("Suara komputer saja (YouTube, webinar)", "Computer sound only (YouTube, webinar)") },
        ]
      : []),
  ];

  return (
    <div className="stack">
      <div className="recorder idle">
        <button type="button" className="recordButton" disabled={starting} onClick={() => void recorder.start(meeting, { source, live })} aria-label={t("Mulai mendengarkan", "Start listening")}>
          <Mic size={34} strokeWidth={1.75} aria-hidden="true" />
        </button>
        {starting ? (
          <TextShimmer>{t("Menunggu izin", "Waiting for permission")}</TextShimmer>
        ) : (
          <p className="muted" style={{ maxWidth: "46ch" }}>
            {source === "mic"
              ? isNative()
                ? t("Ketuk untuk mulai. Setelah itu boleh kunci layar atau pindah aplikasi.", "Tap to start. After that you can lock the screen or switch apps.")
                : t("Ketuk untuk mulai. Letakkan perangkat dekat para pembicara.", "Tap to start. Place the device close to the people speaking.")
              : t(
                  "Ketuk untuk mulai. Pilih tab (Teams web, YouTube) atau Seluruh layar (aplikasi Teams, Zoom), lalu nyalakan Bagikan audio.",
                  "Tap to start. Choose a tab (Teams on the web, YouTube) or Entire screen (the Teams or Zoom app), then turn on Share audio.",
                )}
          </p>
        )}
      </div>

      <div className="group">
        <div className="optionRow">
          <div className="grow">
            <Select
              label={t("Sumber suara", "Sound source")}
              description={
                sharedAudio
                  ? t("Untuk rapat online, pilih suara komputer supaya lawan bicara ikut terekam, juga saat Anda memakai headset.", "For online meetings, choose computer sound so the other side is recorded too, even when you wear a headset.")
                  : t("Di HP dan iPad, Notula mendengar lewat mikrofon. Untuk rapat di perangkat lain, nyalakan pengeras suaranya.", "On phones and iPads, Notula listens through the microphone. For a meeting on another device, turn on its speaker.")
              }
              options={sources}
              value={source}
              onValueChange={(value) => setSource(value as AudioSource)}
            />
          </div>
        </div>
        <div className="optionRow keep">
          <div className="optionText">
            <strong id="opt-live">{t("Transkrip langsung", "Live transcript")}</strong>
            <p>
              {worker === "device"
                ? t("Ucapan menjadi teks beberapa detik setelah terdengar, dikerjakan di perangkat ini sendiri.", "Speech becomes text a few seconds after it is heard, done on this device itself.")
                : worker === "engine"
                ? t("Ucapan menjadi teks beberapa detik setelah terdengar, dikerjakan Whisper di komputer Anda sendiri.", "Speech becomes text a few seconds after it is heard, done by Whisper on your own computer.")
                : browserLive
                  ? source === "online"
                    ? t("Memakai layanan suara browser, yang hanya mendengar mikrofon. Suara komputer tetap terekam dan bisa ditranskripsikan setelahnya.", "Uses the browser's speech service, which only hears the microphone. Computer sound is still recorded and can be transcribed afterwards.")
                    : t("Memakai layanan suara bawaan browser.", "Uses the browser's own speech service.")
                  : t("Belum tersedia di sini. Rekaman tetap tersimpan dan bisa ditranskripsikan setelah selesai.", "Not available here yet. The recording is saved and can be transcribed afterwards.")}
            </p>
          </div>
          <Switch aria-labelledby="opt-live" checked={liveOn && liveAvailable} onCheckedChange={setLiveOn} disabled={!liveAvailable} />
        </div>
        {writesByItself(provider) ? (
          <div className="optionRow keep">
            <div className="optionText">
              <strong id="opt-auto">{t("Notulen otomatis", "Automatic minutes")}</strong>
              <p>
                {provider === "app"
                  ? t("Begitu selesai mendengarkan, aplikasi Claude di perangkat ini langsung menyusun notulen lewat langganan Anda.", "As soon as listening ends, the Claude app on this device writes the minutes through your subscription.")
                  : t("Begitu selesai mendengarkan, Claude langsung menyusun notulen lewat langganan Anda.", "As soon as listening ends, Claude writes the minutes through your subscription.")}
              </p>
            </div>
            <Switch aria-labelledby="opt-auto" checked={settings.autoMinutes} onCheckedChange={(checked) => saveSettings({ autoMinutes: checked })} />
          </div>
        ) : null}
      </div>

      {isNative() ? (
        worker && writesByItself(provider) ? null : (
          <p className="muted small">
            {worker
              ? t("Notulen otomatis belum aktif. Hubungkan aplikasi Claude sekali saja.", "Automatic minutes are off. Connect the Claude app once.")
              : t("Transkrip langsung belum aktif. Unduh bahasanya sekali, lalu perangkat ini bekerja tanpa komputer.", "The live transcript is off. Download the language once, and this device works without a computer.")}{" "}
            <Link to="/pengaturan">{t("Buka Pengaturan", "Open Settings")}</Link>
          </p>
        )
      ) : engine.state === "offline" || engine.state === "needs-code" ? (
        <p className="muted small">
          {t("Mesin Notula belum terhubung, jadi transkrip dan notulen otomatis belum aktif.", "The Notula engine is not connected, so automatic transcripts and minutes are off.")} <Link to="/pengaturan">{t("Hubungkan di Pengaturan", "Connect it in Settings")}</Link>
        </p>
      ) : null}
    </div>
  );
}

function ImportMode({ meeting }: { meeting: Meeting }) {
  const settings = useSettings();
  const worker = useSpeechWorker(meeting.language);
  const jobs = useImportJobs(meeting.id);
  const picker = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  function add(files: FileList | File[]) {
    const { importAudioOnly } = getSettings();
    for (const file of Array.from(files)) startImport(meeting.id, file, { language: meeting.language, audioOnly: importAudioOnly });
  }

  return (
    <div className="stack">
      <div
        className={`importDrop${over ? " over" : ""}`}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          add(event.dataTransfer.files);
        }}
      >
        <Upload size={28} strokeWidth={1.75} aria-hidden="true" />
        <strong>{t("Impor transkrip atau rekaman", "Import a transcript or recording")}</strong>
        <p className="small">{t("Transkrip Teams, Zoom, atau Meet (.vtt, .docx, .srt, .txt), atau rekaman audio dan video", "A Teams, Zoom, or Meet transcript (.vtt, .docx, .srt, .txt), or an audio or video recording")}</p>
        <Button className="tone-accent" onClick={() => picker.current?.click()}>
          {t("Pilih berkas", "Choose file")}
        </Button>
        <input
          ref={picker}
          type="file"
          accept={IMPORT_ACCEPT}
          multiple
          hidden
          onChange={(event) => {
            if (event.target.files) add(event.target.files);
            event.target.value = "";
          }}
        />
      </div>

      {jobs.length > 0 ? (
        <ul className="importJobs" aria-live="polite">
          {jobs.map((job) => (
            <li key={job.id} className="importJob">
              <div className="importJobHead">
                <strong className="clip" title={job.name}>
                  {job.name}
                </strong>
                <span className="muted small nums">{job.keptBytes ? t(`${formatBytes(job.size)} menjadi ${formatBytes(job.keptBytes)}`, `${formatBytes(job.size)} down to ${formatBytes(job.keptBytes)}`) : formatBytes(job.size)}</span>
              </div>
              {job.status === "working" ? (
                <>
                  <Progress value={job.percent} label={job.step} showValue />
                  <p className="muted small">{t("Boleh pindah halaman. Impor tetap berjalan selama Notula terbuka.", "You can open other pages. The import continues while Notula stays open.")}</p>
                  <Button variant="secondary" size="sm" onClick={() => cancelImport(job.id)}>
                    {t("Batalkan", "Cancel")}
                  </Button>
                </>
              ) : (
                <>
                  <p className="small" role={job.status === "failed" ? "alert" : "status"}>
                    {job.status === "done" ? t("Selesai. Isinya sudah masuk ke transkrip.", "Done. Its words are in the transcript.") : job.status === "failed" ? job.error : t("Dibatalkan", "Cancelled")}
                  </p>
                  <Button variant="secondary" size="sm" onClick={() => clearImport(job.id)}>
                    {t("Tutup", "Close")}
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="group">
        <div className="optionRow keep">
          <div className="optionText">
            <strong id="opt-audio">{t("Ambil audionya saja dari video", "Keep only the audio of videos")}</strong>
            <p>{t("Video ratusan megabita menjadi audio sekitar 20 MB per jam sebelum dikirim dan disimpan. Matikan bila videonya ingin ikut disimpan.", "A video of hundreds of megabytes becomes about 20 MB of audio per hour before it is sent and stored. Turn this off to keep the video too.")}</p>
          </div>
          <Switch aria-labelledby="opt-audio" checked={settings.importAudioOnly} onCheckedChange={(checked) => saveSettings({ importAudioOnly: checked })} />
        </div>
      </div>

      {worker ? null : (
        <p className="muted small">
          {isNative()
            ? t("Berkas transkrip langsung bisa diimpor. Untuk mengubah rekaman menjadi teks, unduh bahasanya sekali.", "Transcript files can be imported right away. To turn recordings into text, download the language once.")
            : t("Berkas transkrip langsung bisa diimpor. Untuk mengubah rekaman menjadi teks, mesin Notula harus menyala.", "Transcript files can be imported right away. Turning recordings into text needs the Notula engine.")} <Link to="/pengaturan">{isNative() ? t("Buka Pengaturan", "Open Settings") : t("Hubungkan di Pengaturan", "Connect it in Settings")}</Link>
        </p>
      )}
    </div>
  );
}

function PasteMode({ meeting }: { meeting: Meeting }) {
  const [text, setText] = useState("");
  const [added, setAdded] = useState(0);

  async function add() {
    const segments = parseTranscript(text);
    if (segments.length === 0) return;
    await addTranscript(meeting.id, segments);
    setAdded(segments.length);
    setText("");
  }

  return (
    <div className="stack">
      <Textarea
        label={t("Teks transkrip atau catatan rapat", "Transcript or meeting notes")}
        description={t('Satu ucapan per baris. Awali dengan nama pembicara bila ada, misalnya "Rina: kita mulai rapatnya".', 'One remark per line. Start with the speaker\'s name if you have it, such as "Rina: let us begin".')}
        rows={8}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setAdded(0);
        }}
      />
      <div className="formActions">
        {added > 0 ? (
          <span className="muted small" role="status">
            {t(`${added} bagian masuk ke transkrip`, `${added} passages added to the transcript`)}
          </span>
        ) : null}
        <Button className="tone-accent" onClick={() => void add()} disabled={!text.trim()}>
          {t("Tambahkan ke transkrip", "Add to the transcript")}
        </Button>
      </div>
    </div>
  );
}
