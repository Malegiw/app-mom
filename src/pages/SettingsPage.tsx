import { useEffect, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useSearchParams } from "react-router-dom";
import { ChevronRight, Download, Upload } from "lucide-react";
import { Alert } from "@/components/arc/alert/alert";
import { Badge } from "@/components/arc/badge/badge";
import { Button } from "@/components/arc/button/button";
import { ConfirmMorph } from "@/components/arc/confirm-morph/confirm-morph";
import { Input } from "@/components/arc/input/input";
import SegmentedControl from "@/components/arc/segmented-control/segmented-control";
import { Select } from "@/components/arc/select/select";
import { LANGUAGE_OPTIONS } from "@/components/NewMeetingDialog";
import { useRecorder } from "@/components/recorder/RecorderProvider";
import { WorkSection } from "@/components/settings/DeviceSections";
import { Row, Section, Toggle } from "@/components/settings/parts";
import { PALETTES, paletteLabel } from "@/lib/appearance";
import { exportBackup, restoreBackup } from "@/lib/backup";
import { db, deleteEverything } from "@/lib/db";
import { enginePairing, refreshEngine, useEngine, type EngineInfo, type Pairing as PairingDetails } from "@/lib/engine";
import { downloadBlob } from "@/lib/export";
import { formatBytes, todayISO } from "@/lib/format";
import { DETAIL_LEVELS, detailHint, detailLabel, formatNumber, t } from "@/lib/i18n";
import { isNative } from "@/lib/native";
import { saveSettings, useSettings, type ReadingSize, type Settings, type ThemeChoice } from "@/lib/settings";
import { workModeOf } from "@/lib/transcribe";
import type { DetailLevel, Lang } from "@/lib/types";

const PUBLISHED_APP = "https://malegiw.github.io/app-mom/";
const percent = (share: number | null) => (share === null ? "0%" : `${Math.round(share * 100)}%`);
const capitalize = (text: string) => (text ? text[0].toUpperCase() + text.slice(1) : text);

const engineModels = () => [
  { value: "default", label: t("Bawaan Claude Code", "Claude Code's default") },
  { value: "opus", label: t("Opus (paling teliti)", "Opus (most thorough)") },
  { value: "sonnet", label: t("Sonnet (lebih hemat kuota)", "Sonnet (uses less of your plan)") },
  { value: "haiku", label: t("Haiku (paling cepat)", "Haiku (fastest)") },
];
const apiModels = () => [
  { value: "claude-opus-5-5", label: t("Claude Opus 5.5 (paling teliti)", "Claude Opus 5.5 (most thorough)") },
  { value: "claude-sonnet-5-5", label: t("Claude Sonnet 5.5 (seimbang)", "Claude Sonnet 5.5 (balanced)") },
  { value: "claude-haiku-5-5", label: t("Claude Haiku 5.5 (paling hemat)", "Claude Haiku 5.5 (cheapest)") },
];

export function SettingsPage() {
  const settings = useSettings();
  const native = isNative();
  const mode = workModeOf(settings);
  const [params, setParams] = useSearchParams();
  // An address that arrived in a link is only used after the person says yes: a link from anyone could name any server.
  const [offered, setOffered] = useState<string | null>(null);

  useEffect(() => {
    const address = params.get("mesin")?.trim().replace(/\/+$/, "") ?? "";
    if (!address) return;
    if (/^https:\/\/[^/\s]+$/i.test(address)) setOffered(address);
    setParams({}, { replace: true });
  }, [params, setParams]);

  return (
    <main className="page narrow">
      <div>
        <h1 className="pageTitle">{t("Pengaturan", "Settings")}</h1>
        <p className="lede">{t("Pengaturan tersimpan hanya di perangkat ini.", "Settings are kept on this device only.")}</p>
      </div>

      {offered ? (
        <Alert tone="info" title={t("Sambungkan ke mesin Notula ini?", "Connect to this Notula engine?")}>
          <div className="stack tight">
            <p>
              {t("Tautan yang Anda buka mengusulkan alamat", "The link you opened suggests the address")} <code>{offered}</code>.{" "}
              {t("Sambungkan hanya jika itu mesin Anda sendiri, karena transkrip rapat dikirim ke sana.", "Connect only if it is your own engine, because meeting transcripts are sent there.")}
            </p>
            <div className="row">
              <Button
                className="tone-accent"
                size="sm"
                onClick={() => {
                  saveSettings({ engineUrl: offered });
                  setOffered(null);
                  void refreshEngine();
                }}
              >
                {t("Sambungkan", "Connect")}
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setOffered(null)}>
                {t("Abaikan", "Ignore")}
              </Button>
            </div>
          </div>
        </Alert>
      ) : null}

      <div className="settings">
        {native ? <WorkSection settings={settings} /> : null}
        {mode === "device" ? null : <EngineSection settings={settings} optional={mode === "auto"} />}
        <AppearanceSection settings={settings} />

        <Section id="notulen" title={t("Notulen", "Minutes")}>
          <div className="group">
            <Row title={t("Bahasa notulen", "Language of the minutes")} hint={t("Juga dipakai untuk judul bagian di berkas ekspor.", "Also used for the headings in exported files.")}>
              <SegmentedControl label={t("Bahasa notulen", "Language of the minutes")} options={LANGUAGE_OPTIONS} value={settings.language} onValueChange={(language) => saveSettings({ language: language as Lang })} />
            </Row>
            <Row title={t("Tingkat rincian", "Level of detail")} hint={detailHint(settings.detail)}>
              <SegmentedControl label={t("Tingkat rincian", "Level of detail")} options={DETAIL_LEVELS.map((value) => ({ value, label: detailLabel(value) }))} value={settings.detail} onValueChange={(detail) => saveSettings({ detail: detail as DetailLevel })} />
            </Row>
            <Toggle id="auto" title={t("Notulen otomatis", "Automatic minutes")} hint={t("Begitu selesai mendengarkan, Claude langsung menyusun notulen.", "As soon as listening ends, Claude writes the minutes.")} checked={settings.autoMinutes} onChange={(autoMinutes) => saveSettings({ autoMinutes })} />
            <Toggle id="visual" title={t("Gambar buatan Claude", "Pictures by Claude")} hint={native ? t("Claude menggambar diagram dan infografik. Hanya lewat mesin di komputer.", "Claude draws diagrams and infographics. Only through the engine on your computer.") : t("Claude menggambar diagram dan infografik untuk notulen.", "Claude draws diagrams and infographics for the minutes.")} checked={settings.makeVisuals} onChange={(makeVisuals) => saveSettings({ makeVisuals })} />
          </div>
          {mode === "device" ? null : <Select label={t("Model Claude di mesin", "Claude model on the engine")} options={engineModels()} value={settings.engineModel || "default"} onValueChange={(engineModel) => saveSettings({ engineModel })} />}
        </Section>

        <Section id="rekaman" title={t("Rekaman", "Recording")}>
          <div className="group">
            <Toggle id="ulang" title={t("Baca ulang seluruh rekaman", "Read the whole recording again")} hint={t("Setelah selesai, rekaman utuh ditranskripsikan sekali lagi. Hasilnya lebih tepat daripada transkrip langsung.", "When you finish, the full recording is transcribed once more. The result is more accurate than the live transcript.")} checked={settings.refineTranscript} onChange={(refineTranscript) => saveSettings({ refineTranscript })} />
            <Toggle id="audio" title={t("Ambil audionya saja dari video", "Keep only the audio of videos")} hint={t("Video impor dikecilkan menjadi sekitar 20 MB per jam sebelum dikirim dan disimpan.", "Imported videos shrink to about 20 MB per hour before they are sent and stored.")} checked={settings.importAudioOnly} onChange={(importAudioOnly) => saveSettings({ importAudioOnly })} />
          </div>
        </Section>

        <Section id="dokumen" title={t("Dokumen", "Documents")} lede={t("Tampil di kepala berkas Word, Excel, dan PowerPoint.", "Shown at the top of Word, Excel, and PowerPoint files.")}>
          <div className="fieldGrid">
            <Input label={t("Nama organisasi", "Organization")} value={settings.organization} onChange={(event) => saveSettings({ organization: event.target.value })} />
            <Input label={t("Nama notulis", "Note-taker")} value={settings.notetaker} onChange={(event) => saveSettings({ notetaker: event.target.value })} />
          </div>
        </Section>

        <DataSection />

        <Section id="tanpa-mesin" title={native ? t("Cara lain", "Other ways") : t("Tanpa mesin", "Without the engine")}>
          {native ? null : (
            <p>
              {t("Di iPhone dan iPad, aplikasi Notula yang dipasang lewat Xcode bisa mentranskripsikan dan membuat notulen sendiri, tanpa komputer yang menyala. Di browser cara itu tidak tersedia.", "On iPhone and iPad, the Notula app installed with Xcode can transcribe and write minutes on its own, with no computer running. A browser cannot do that.")}
            </p>
          )}
          <p>
            {native
              ? t("Tab Notulen selalu menawarkan salin dan tempel lewat claude.ai dengan langganan yang sama.", "The Minutes tab always offers copying and pasting through claude.ai with the same subscription.")
              : t("Saat mesin mati, tab Notulen menawarkan salin dan tempel lewat claude.ai dengan langganan yang sama. Kunci API tidak diperlukan.", "When the engine is off, the Minutes tab offers copying and pasting through claude.ai with the same subscription. No API key is needed.")}
          </p>
          <details className="fold">
            <summary>
              <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" />
              {t("Pakai kunci API (ditagih terpisah dari langganan)", "Use an API key (billed separately from the subscription)")}
            </summary>
            <div className="stack">
              <Input label={t("Kunci API Claude", "Claude API key")} type="password" autoComplete="off" spellCheck={false} value={settings.anthropicKey} onChange={(event) => saveSettings({ anthropicKey: event.target.value.trim() })} />
              <Select label={t("Model untuk kunci API", "Model for the API key")} options={apiModels()} value={settings.model} onValueChange={(model) => saveSettings({ model })} />
              <Input label={t("Kunci API ElevenLabs untuk transkripsi", "ElevenLabs API key for transcription")} type="password" autoComplete="off" spellCheck={false} value={settings.elevenLabsKey} onChange={(event) => saveSettings({ elevenLabsKey: event.target.value.trim() })} />
            </div>
          </details>
        </Section>
      </div>
    </main>
  );
}

interface Check {
  title: string;
  ok: boolean;
  text: string;
}

function checksOf(engine: EngineInfo): Check[] {
  return [
    {
      title: t("Transkripsi", "Transcription"),
      ok: engine.whisper,
      text: engine.whisper ? t("Whisper siap. Suara tidak dikirim ke layanan mana pun.", "Whisper is ready. Your audio is not sent to any service.") : t("Whisper atau modelnya belum terpasang di komputer mesin.", "Whisper or its model is not installed on the engine's computer."),
    },
    {
      title: "Claude Code",
      ok: engine.claude.installed && engine.claude.loggedIn,
      text: !engine.claude.installed
        ? t("Claude Code belum terpasang di komputer mesin.", "Claude Code is not installed on the engine's computer.")
        : engine.claude.loggedIn
          ? t(`Masuk dengan langganan ${capitalize(engine.claude.plan)}`.trim(), `Signed in with your ${capitalize(engine.claude.plan)} subscription`.replace("  ", " "))
          : t("Belum masuk. Di Terminal komputer mesin, jalankan claude lalu ketik /login.", "Not signed in. In Terminal on the engine's computer, run claude and type /login."),
    },
  ];
}

/** `optional`: this iPhone or iPad can also work on its own, so a missing engine is no problem. */
function EngineSection({ settings, optional }: { settings: Settings; optional: boolean }) {
  const engine = useEngine();
  const [checking, setChecking] = useState(false);
  const ready = engine.state === "ready";
  // On the engine's own computer the page is opened from localhost. Anywhere else it is a phone, tablet, or the published site.
  const onEngineComputer = ["localhost", "127.0.0.1"].includes(window.location.hostname);
  const checks = checksOf(engine);
  const problems = ready ? checks.filter((check) => !check.ok) : [];
  const usage = engine.usage && (engine.usage.fiveHour !== null || engine.usage.sevenDay !== null) ? engine.usage : null;

  async function recheck() {
    setChecking(true);
    await refreshEngine();
    setChecking(false);
  }

  return (
    <Section
      id="mesin"
      title={t("Mesin Notula", "Notula engine")}
      lede={
        optional
          ? t("Pilihan tambahan. Bila komputer Anda menyala, transkrip dan notulen dikerjakan di sana, lengkap dengan gambar buatan Claude.", "An optional extra. While your computer is on, it makes the transcripts and minutes, including Claude's pictures.")
          : t("Program di komputer Anda yang mengubah suara menjadi teks dan meminta Claude menyusun notulen, memakai langganan Anda.", "A program on your computer that turns speech into text and has Claude write the minutes, using your subscription.")
      }
      action={
        <Button variant="secondary" size="sm" onClick={() => void recheck()} loading={checking}>
          {t("Periksa lagi", "Check again")}
        </Button>
      }
    >
      {engine.state === "offline" && optional && !settings.engineUrl ? null : engine.state === "offline" ? (
        <Alert tone={optional ? "info" : "warning"} title={t("Mesin belum terhubung", "The engine is not connected")}>
          {onEngineComputer ? (
            <>
              {t("Di folder proyek, jalankan", "In the project folder, run")} <code>npm start</code>, {t("lalu ketuk Periksa lagi.", "then tap Check again.")}
            </>
          ) : (
            t("Pastikan komputer mesin menyala dan tidak tidur, dan Tailscale aktif di komputer itu dan di perangkat ini. Lalu ketuk Periksa lagi.", "Make sure the engine's computer is on and awake, and that Tailscale is active both there and on this device. Then tap Check again.")
          )}
        </Alert>
      ) : engine.state === "needs-code" ? (
        <Alert tone="warning" title={t("Mesin butuh kode akses", "The engine needs its access code")}>
          {t("Kodenya tampil di Pengaturan pada komputer mesin. Lewat alamat Tailscale (berakhiran .ts.net) kode tidak diperlukan.", "The code is shown in Settings on the engine's computer. Through a Tailscale address (ending in .ts.net) no code is needed.")}
        </Alert>
      ) : null}
      {problems.map((check) => (
        <Alert key={check.title} tone="warning" title={check.title}>
          {check.text}
        </Alert>
      ))}

      {ready ? (
        <div className="group">
          <Row title={problems.length === 0 ? t("Transkrip dan notulen otomatis siap", "Automatic transcripts and minutes are ready") : t("Mesin terhubung", "Engine connected")} hint={[t(`Versi ${engine.version}`, `Version ${engine.version}`), engine.base.replace(/^https?:\/\//, "")].filter(Boolean).join(", ")}>
            <Badge tone="success">{t("Terhubung", "Connected")}</Badge>
          </Row>
          {checks
            .filter((check) => check.ok)
            .map((check) => (
              <Row key={check.title} title={check.title} hint={check.text} />
            ))}
          {usage ? <Row title={t("Kuota langganan terpakai", "Subscription used")} hint={<span className="nums">{t(`${percent(usage.fiveHour)} dari jatah 5 jam, ${percent(usage.sevenDay)} dari jatah 7 hari`, `${percent(usage.fiveHour)} of the 5 hour limit, ${percent(usage.sevenDay)} of the 7 day limit`)}</span>} /> : null}
        </div>
      ) : null}

      {onEngineComputer ? null : (
        <div className="fieldGrid">
          <div className={engine.state === "needs-code" || settings.engineCode ? undefined : "span2"}>
            <Input
              label={t("Alamat mesin", "Engine address")}
              description={t("Terisi sendiri bila Anda membuka tautan sambung dari komputer mesin.", "Filled in for you when you open the connect link from the engine's computer.")}
              placeholder="https://nama-mac.tailnet.ts.net"
              type="url"
              inputMode="url"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={settings.engineUrl}
              onChange={(event) => saveSettings({ engineUrl: event.target.value.trim() })}
              onBlur={() => void refreshEngine()}
            />
          </div>
          {engine.state === "needs-code" || settings.engineCode ? (
            <Input label={t("Kode akses", "Access code")} autoComplete="off" autoCapitalize="characters" spellCheck={false} value={settings.engineCode} onChange={(event) => saveSettings({ engineCode: event.target.value.trim().toUpperCase() })} onBlur={() => void refreshEngine()} />
          ) : null}
        </div>
      )}
      {onEngineComputer && ready ? <Pairing engine={engine} /> : null}
    </Section>
  );
}

/** Shown on the engine's own computer: how the other devices reach it. */
function Pairing({ engine }: { engine: EngineInfo }) {
  const [pairing, setPairing] = useState<PairingDetails | null>(null);
  const [copied, setCopied] = useState("");

  useEffect(() => {
    let cancelled = false;
    void enginePairing().then((result) => !cancelled && setPairing(result));
    return () => {
      cancelled = true;
    };
  }, [engine]);

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
      window.setTimeout(() => setCopied(""), 2500);
    } catch {
      // Clipboard refused: every address is on screen to be copied by hand.
    }
  }

  if (!pairing) return null;
  if (!pairing.enabled) {
    return (
      <p>
        {t("Agar iPhone, iPad, dan MacBook bisa memakai mesin ini dari mana saja, jalankan dengan", "To use this engine from your iPhone, iPad, and MacBook anywhere, start it with")} <code>npm run start:remote</code> {t("(perlu Tailscale).", "(needs Tailscale).")}
      </p>
    );
  }
  const remote = pairing.urls.find((url) => url.endsWith(".ts.net")) ?? "";
  const query = `pengaturan?mesin=${encodeURIComponent(remote)}`;
  const links = remote
    ? [
        { title: t("Tautan untuk browser", "Link for the browser"), hint: t("Buka di Safari atau Chrome pada perangkat lain, lalu ketuk Sambungkan.", "Open it in Safari or Chrome on the other device, then tap Connect."), url: `${PUBLISHED_APP}#/${query}` },
        { title: t("Tautan untuk aplikasi iPhone dan iPad", "Link for the iPhone and iPad app"), hint: t("Untuk aplikasi Notula yang dipasang lewat Xcode.", "For the Notula app installed with Xcode."), url: `notula://${query}` },
      ]
    : [];

  return (
    <>
      <h3>{t("Sambungkan perangkat lain", "Connect other devices")}</h3>
      {pairing.tailscale === "stopped" ? (
        <Alert tone="warning" title={t("Tailscale sedang mati di komputer ini", "Tailscale is off on this computer")}>
          {t("iPhone dan iPad hanya bisa tersambung dari Wi-Fi yang sama. Buka Tailscale di komputer ini, nyalakan, lalu ketuk Periksa lagi.", "Your iPhone and iPad can only connect from the same Wi-Fi. Open Tailscale on this computer, turn it on, then tap Check again.")}
        </Alert>
      ) : null}
      {pairing.tailscale === "missing" ? (
        <Alert tone="warning" title={t("Tailscale belum terpasang di komputer ini", "Tailscale is not installed on this computer")}>
          {t("Tanpa Tailscale, iPhone dan iPad hanya bisa tersambung dari Wi-Fi yang sama.", "Without Tailscale, your iPhone and iPad can only connect from the same Wi-Fi.")}
        </Alert>
      ) : null}
      <div className="group">
        {links.map((link) => (
          <Row key={link.url} title={link.title} hint={link.hint}>
            <Button variant="secondary" size="sm" onClick={() => void copy(link.url)}>
              {copied === link.url ? t("Tersalin", "Copied") : t("Salin tautan", "Copy link")}
            </Button>
          </Row>
        ))}
        {pairing.urls.map((url) => (
          <Row key={url} title={url.endsWith(".ts.net") ? t("Alamat dari mana saja", "Address from anywhere") : t("Alamat di Wi-Fi yang sama", "Address on the same Wi-Fi")} hint={<code>{url}</code>} />
        ))}
        <Row title={t("Kode akses", "Access code")} hint={t("Hanya diminta di Wi-Fi yang sama. Lewat Tailscale tidak perlu.", "Only asked for on the same Wi-Fi. Not needed through Tailscale.")}>
          <code>{pairing.code}</code>
        </Row>
      </div>
    </>
  );
}

function AppearanceSection({ settings }: { settings: Settings }) {
  const themes: { value: ThemeChoice; label: string }[] = [
    { value: "system", label: t("Ikut perangkat", "Match device") },
    { value: "light", label: t("Terang", "Light") },
    { value: "dark", label: t("Gelap", "Dark") },
  ];
  const sizes: { value: ReadingSize; label: string }[] = [
    { value: "normal", label: t("Biasa", "Normal") },
    { value: "large", label: t("Besar", "Large") },
    { value: "xlarge", label: t("Terbesar", "Largest") },
  ];
  return (
    <Section id="tampilan" title={t("Tampilan", "Appearance")}>
      <div className="group">
        <Row title={t("Bahasa aplikasi", "App language")}>
          <SegmentedControl label={t("Bahasa aplikasi", "App language")} options={LANGUAGE_OPTIONS} value={settings.uiLanguage} onValueChange={(uiLanguage) => saveSettings({ uiLanguage: uiLanguage as Lang })} />
        </Row>
        <Row title={t("Terang atau gelap", "Light or dark")}>
          <SegmentedControl label={t("Terang atau gelap", "Light or dark")} options={themes} value={settings.theme} onValueChange={(theme) => saveSettings({ theme: theme as ThemeChoice })} />
        </Row>
        <Row title={t("Ukuran teks bacaan", "Reading text size")} hint={t("Untuk notulen dan transkrip.", "For minutes and transcripts.")}>
          <SegmentedControl label={t("Ukuran teks bacaan", "Reading text size")} options={sizes} value={settings.readingSize} onValueChange={(readingSize) => saveSettings({ readingSize: readingSize as ReadingSize })} />
        </Row>
      </div>
      <fieldset className="paletteField">
        <legend>{t("Tema warna", "Color theme")}</legend>
        <div className="palettes">
          {PALETTES.map((palette) => (
            <label key={palette} className="palette">
              <input type="radio" name="palette" className="srOnly" value={palette} checked={settings.palette === palette} onChange={() => saveSettings({ palette })} />
              <span className="swatch" data-swatch={palette} aria-hidden="true">
                {[10, 18, 24, 14, 20].map((height, index) => (
                  <i key={index} style={{ height }} />
                ))}
              </span>
              {paletteLabel(palette)}
            </label>
          ))}
        </div>
      </fieldset>
    </Section>
  );
}

function DataSection() {
  const { recorder } = useRecorder();
  const count = useLiveQuery(() => db.meetings.count(), []) ?? 0;
  const picker = useRef<HTMLInputElement>(null);
  const [used, setUsed] = useState(0);
  const [saving, setSaving] = useState<number | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void db.assets
      .toArray()
      .then((assets) => !cancelled && setUsed(assets.reduce((sum, asset) => sum + asset.blob.size, 0)))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [count]);

  async function save() {
    setMessage(null);
    setSaving(0);
    try {
      const { blob, meetings } = await exportBackup(setSaving);
      downloadBlob(blob, `${t("Cadangan Notula", "Notula backup")} ${todayISO()}.zip`);
      setMessage({ tone: "success", text: t(`${formatNumber(meetings)} rapat masuk ke berkas cadangan (${formatBytes(blob.size)}).`, `${formatNumber(meetings)} meetings are in the backup file (${formatBytes(blob.size)}).`) });
    } catch {
      setMessage({ tone: "danger", text: t("Cadangan gagal dibuat. Memori perangkat mungkin tidak cukup untuk semua rekaman.", "The backup could not be made. The device may not have enough memory for every recording.") });
    } finally {
      setSaving(null);
    }
  }

  async function restore(file: File) {
    setMessage(null);
    setRestoring(true);
    try {
      const { added, updated, kept } = await restoreBackup(file);
      setMessage({
        tone: "success",
        text: t(`${formatNumber(added)} rapat ditambahkan, ${formatNumber(updated)} diperbarui, ${formatNumber(kept)} sudah sama atau lebih baru di perangkat ini.`, `${formatNumber(added)} meetings added, ${formatNumber(updated)} updated, ${formatNumber(kept)} already the same or newer on this device.`),
      });
    } catch (cause) {
      setMessage({ tone: "danger", text: cause instanceof Error ? cause.message : t("Cadangan gagal dibaca.", "The backup could not be read.") });
    } finally {
      setRestoring(false);
    }
  }

  return (
    <Section
      id="data"
      title={t("Data dan cadangan", "Data and backup")}
      lede={
        count > 0
          ? t(`${formatNumber(count)} rapat${used > 0 ? ` dan ${formatBytes(used)} rekaman serta gambar` : ""} tersimpan di perangkat ini saja.`, `${formatNumber(count)} ${count === 1 ? "meeting" : "meetings"}${used > 0 ? ` and ${formatBytes(used)} of recordings and pictures` : ""} are kept on this device only.`)
          : t("Belum ada rapat yang tersimpan di perangkat ini.", "No meetings on this device yet.")
      }
    >
      {message ? (
        <Alert tone={message.tone} title={message.tone === "success" ? t("Selesai", "Done") : t("Belum berhasil", "That did not work")} onDismiss={() => setMessage(null)}>
          {message.text}
        </Alert>
      ) : null}
      <div className="group">
        <Row title={t("Simpan cadangan", "Save a backup")} hint={t("Satu berkas berisi semua rapat, rekaman, dan gambar. Simpan di iCloud Drive agar aman.", "One file with every meeting, recording, and picture. Keep it in iCloud Drive to be safe.")}>
          <Button variant="secondary" size="sm" onClick={() => void save()} loading={saving !== null} disabled={count === 0}>
            <Download size={16} strokeWidth={1.75} aria-hidden="true" />
            {t("Simpan", "Save")}
          </Button>
        </Row>
        <Row
          title={t("Pulihkan cadangan", "Restore a backup")}
          hint={
            isNative()
              ? t("Pindahkan rapat dari Notula di Safari: simpan cadangan di sana, lalu pilih berkasnya di sini.", "Move meetings over from Notula in Safari: save a backup there, then choose the file here.")
              : t("Menambah rapat dari berkas cadangan. Rapat yang lebih baru di sini tidak tertimpa.", "Adds the meetings from a backup file. Newer versions on this device are not overwritten.")
          }
        >
          <Button variant="secondary" size="sm" onClick={() => picker.current?.click()} loading={restoring}>
            <Upload size={16} strokeWidth={1.75} aria-hidden="true" />
            {t("Pilih berkas", "Choose file")}
          </Button>
          <input
            ref={picker}
            type="file"
            accept=".zip,application/zip"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void restore(file);
            }}
          />
        </Row>
      </div>
      {count > 0 && recorder.meetingId === null ? (
        <div>
          <ConfirmMorph
            label={t("Hapus semua rapat", "Delete all meetings")}
            prompt={t(`Hapus ${formatNumber(count)} rapat?`, `Delete ${formatNumber(count)} meetings?`)}
            confirmLabel={t("Tahan untuk menghapus", "Hold to delete")}
            confirmMode="hold"
            onConfirm={() => deleteEverything()}
          />
        </div>
      ) : null}
    </Section>
  );
}
