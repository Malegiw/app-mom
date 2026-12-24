import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { Pencil, Sparkles } from "lucide-react";
import { Alert } from "@/components/arc/alert/alert";
import { Avatar } from "@/components/arc/avatar/avatar";
import { Button } from "@/components/arc/button/button";
import { DropdownMenu, type DropdownItem } from "@/components/arc/dropdown-menu/dropdown-menu";
import { EmptyState } from "@/components/arc/empty-state/empty-state";
import SegmentedControl from "@/components/arc/segmented-control/segmented-control";
import { AgentProgress } from "@/components/beui/agent-progress";
import { editMeeting, listAssets } from "@/lib/db";
import { modelDisplayName, useEngine } from "@/lib/engine";
import { documentLanguage } from "@/lib/export";
import { formatDate, todayISO } from "@/lib/format";
import { DETAIL_LEVELS, detailHint, detailLabel, formatNumber, t, titleOf } from "@/lib/i18n";
import { pickProvider, type MinutesGenerator } from "@/lib/minutesJobs";
import { isNative } from "@/lib/native";
import { saveSettings, useSettings } from "@/lib/settings";
import type { ActionItem, Asset, DetailLevel, Meeting, Minutes } from "@/lib/types";
import { drawVisualSummary, hasVisualContent } from "@/lib/visual";
import { Cited, useCitation } from "./Cited";
import { ExportPanel } from "./ExportPanel";
import { HandoffPanel } from "./HandoffPanel";

interface MinutesTabProps {
  meeting: Meeting;
  generator: MinutesGenerator;
  /** This meeting is being recorded right now. */
  recording: boolean;
  onOpenTab: (tab: string) => void;
  onEdit: () => void;
}

export function MinutesTab({ meeting, generator, recording, onOpenTab, onEdit }: MinutesTabProps) {
  const settings = useSettings();
  const engine = useEngine();
  const [handingOff, setHandingOff] = useState(false);
  const provider = pickProvider(engine, settings);
  const hasTranscript = meeting.segments.length > 0;

  if (generator.working) {
    return (
      <div className="panel working" aria-busy="true">
        <AgentProgress label={generator.stage === "app" ? t("Menunggu jawaban aplikasi Claude", "Waiting for the Claude app") : generator.stage === "drawing" ? t("Menyiapkan gambar notulen", "Preparing the pictures") : t("Menyusun notulen dari transkrip", "Writing the minutes from the transcript")} />
        <p className="muted small nums">
          {generator.stage === "app"
            ? t("Claude menulis lewat aplikasi Pintasan, lalu Notula terbuka lagi dengan sendirinya. Biarkan pintasannya selesai. Rapat panjang bisa butuh beberapa menit.", "Claude is writing through the Shortcuts app, and Notula opens again by itself afterwards. Let the shortcut finish. A long meeting can take a few minutes.")
            : generator.stage === "drawing"
            ? t("Gambar buatan Claude sedang diubah menjadi berkas gambar.", "Claude's drawings are being turned into picture files.")
            : generator.progress > 0
              ? t(`${formatNumber(generator.progress)} karakter ditulis`, `${formatNumber(generator.progress)} characters written`)
              : t("Claude sedang membaca transkrip. Rapat panjang bisa butuh beberapa menit, dan Anda boleh membuka halaman lain.", "Claude is reading the transcript. A long meeting can take a few minutes, and you can open other pages meanwhile.")}
        </p>
        <Button variant="secondary" size="sm" onClick={generator.cancel}>
          {t("Batalkan", "Cancel")}
        </Button>
      </div>
    );
  }

  if (handingOff) return <HandoffPanel meeting={meeting} onDone={() => setHandingOff(false)} onCancel={() => setHandingOff(false)} />;

  const write = (detail?: DetailLevel) => {
    if (detail) saveSettings({ detail });
    if (provider) void generator.generate(detail);
    else setHandingOff(true);
  };
  const errorAlert = generator.error ? (
    <Alert tone="danger" title={t("Notulen belum berhasil dibuat", "The minutes could not be written")} onDismiss={generator.clearError}>
      {generator.error}
    </Alert>
  ) : null;

  if (meeting.minutes) return <Written meeting={meeting} minutes={meeting.minutes} alert={errorAlert} canRewrite={hasTranscript && !recording} onWrite={write} onOpenTab={onOpenTab} onEdit={onEdit} />;

  if (recording || !hasTranscript) {
    return (
      <EmptyState
        title={t("Notulen belum dibuat", "No minutes yet")}
        description={
          recording
            ? t("Rapat masih direkam. Notulen bisa dibuat setelah rekaman selesai.", "The meeting is still being recorded. The minutes can be written once it is finished.")
            : t("Notulen disusun dari transkrip. Rekam rapat, impor berkas, atau tempel catatan lebih dulu.", "The minutes are written from the transcript. Record the meeting, import a file, or paste your notes first.")
        }
        action={
          <div className="row" style={{ justifyContent: "center" }}>
            <Button className="tone-accent" onClick={() => onOpenTab("transkrip")}>
              {recording ? t("Lihat rekaman", "Show the recording") : t("Tambah transkrip", "Add a transcript")}
            </Button>
            {recording ? null : (
              <Button variant="secondary" onClick={onEdit}>
                {t("Tulis sendiri", "Write by hand")}
              </Button>
            )}
          </div>
        }
      />
    );
  }

  return (
    <div className="stack">
      {errorAlert}
      {provider ? null : isNative() ? (
        <Alert tone="warning" title={t("Claude belum terhubung di perangkat ini", "Claude is not connected on this device")}>
          {t("Hubungkan aplikasi Claude sekali di Pengaturan, lalu notulen dibuat dengan langganan Anda tanpa komputer. Sementara itu, salin dan tempel lewat claude.ai tetap bisa.", "Connect the Claude app once in Settings, and the minutes are written with your subscription, without a computer. Until then, copying and pasting through claude.ai works too.")}{" "}
          <Link to="/pengaturan">{t("Buka Pengaturan", "Open Settings")}</Link>
        </Alert>
      ) : engine.state === "offline" || engine.state === "needs-code" ? (
        <Alert tone="warning" title={t("Mesin Notula belum terhubung", "The Notula engine is not connected")}>
          {t("Notulen otomatis lewat langganan Claude perlu mesin di komputer Anda menyala. Sementara itu, salin dan tempel lewat claude.ai tetap bisa.", "Automatic minutes through your Claude subscription need the engine running on your computer. Until then, copying and pasting through claude.ai works too.")}{" "}
          <Link to="/pengaturan">{t("Buka Pengaturan", "Open Settings")}</Link>
        </Alert>
      ) : null}
      <div className="panel stack">
        <div>
          <h2 className="sectionTitle">{t("Buat notulen", "Write the minutes")}</h2>
          <p className="muted">{t("Pembukaan, tujuan, pembahasan, keputusan, tindak lanjut, dan pertanyaan terbuka, masing-masing dengan waktunya di rekaman.", "Opening, objectives, discussion, decisions, follow-ups, and open questions, each with its time in the recording.")}</p>
        </div>
        <div className="labeled">
          <span>{t("Tingkat rincian", "Level of detail")}</span>
          <SegmentedControl label={t("Tingkat rincian", "Level of detail")} options={DETAIL_LEVELS.map((value) => ({ value, label: detailLabel(value) }))} value={settings.detail} onValueChange={(value) => saveSettings({ detail: value as DetailLevel })} fullWidth />
          <p className="muted small">{detailHint(settings.detail)}</p>
        </div>
        <div className="row">
          <Button className="tone-accent" onClick={() => write()}>
            <Sparkles size={18} strokeWidth={1.75} aria-hidden="true" />
            {provider ? t("Buat notulen", "Write the minutes") : t("Buat lewat claude.ai", "Write through claude.ai")}
          </Button>
          <Button variant="secondary" onClick={onEdit}>
            {t("Tulis sendiri", "Write by hand")}
          </Button>
          {provider ? (
            <Button variant="ghost" onClick={() => setHandingOff(true)}>
              {t("Salin-tempel lewat claude.ai", "Copy and paste through claude.ai")}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

interface Section {
  id: string;
  title: string;
  count?: number;
  link?: { label: string; onClick: () => void };
  body: ReactNode;
}

function originOf(minutes: Minutes): string {
  if (minutes.source !== "ai") return t("Ditulis sendiri", "Written by hand");
  return [
    t(`Disusun ${minutes.model ? modelDisplayName(minutes.model) : "Claude"}`, `Written by ${minutes.model ? modelDisplayName(minutes.model) : "Claude"}`),
    minutes.detail ? t(`rincian ${detailLabel(minutes.detail).toLowerCase()}`, `${detailLabel(minutes.detail).toLowerCase()} detail`) : "",
    minutes.generatedAt ? formatDate(todayISO(new Date(minutes.generatedAt)), false) : "",
  ]
    .filter(Boolean)
    .join(", ");
}

function Written({
  meeting,
  minutes,
  alert,
  canRewrite,
  onWrite,
  onOpenTab,
  onEdit,
}: {
  meeting: Meeting;
  minutes: Minutes;
  alert: ReactNode;
  canRewrite: boolean;
  onWrite: (detail?: DetailLevel) => void;
  onOpenTab: (tab: string) => void;
  onEdit: () => void;
}) {
  const pictures = useLiveQuery(() => listAssets(meeting.id, "image"), [meeting.id]) ?? [];
  // Pictures the person added, and pictures Claude drew for the minutes, are shown in separate sections.
  const images = pictures.filter((image) => !image.generated);
  const drawings = pictures.filter((image) => image.generated);
  const attendees = meeting.attendees.filter((attendee) => attendee.name.trim());
  const questions = minutes.openQuestions ?? [];

  const rewrite: DropdownItem[] = [
    ...(canRewrite ? DETAIL_LEVELS.map((level) => ({ label: t(`Buat ulang, rincian ${detailLabel(level).toLowerCase()}`, `Rewrite with ${detailLabel(level).toLowerCase()} detail`), onSelect: () => onWrite(level) })) : []),
    ...(meeting.previousMinutes
      ? [
          {
            label: t("Kembalikan versi sebelumnya", "Bring back the previous version"),
            separatorBefore: canRewrite,
            // The two versions trade places, so going back can itself be undone.
            onSelect: () =>
              void editMeeting(meeting.id, (current) => {
                if (!current.previousMinutes) return;
                const { minutes: now, previousMinutes: before } = current;
                current.minutes = before;
                if (now) current.previousMinutes = now;
                else delete current.previousMinutes;
              }),
          },
        ]
      : []),
  ];

  const tick = (index: number, task: string, done: boolean) =>
    void editMeeting(meeting.id, (current) => {
      const item = current.minutes?.actionItems[index];
      if (item && item.task === task) item.done = done;
    });

  const sections: Section[] = [];
  if (minutes.topic || minutes.opening) {
    sections.push({
      id: "pembukaan",
      title: t("Pembukaan", "Opening"),
      body: (
        <>
          {minutes.topic ? <p className="topic">{minutes.topic}</p> : null}
          {minutes.opening ? <p className="prose">{minutes.opening}</p> : null}
        </>
      ),
    });
  }
  if (minutes.objectives.length > 0) {
    sections.push({
      id: "tujuan",
      title: t("Tujuan", "Objectives"),
      body: (
        <ul className="bullets">
          {minutes.objectives.map((item, index) => (
            <li key={index}>{item}</li>
          ))}
        </ul>
      ),
    });
  }
  if (minutes.discussion.length > 0) {
    sections.push({
      id: "isi",
      title: t("Isi pembahasan", "Discussion"),
      count: minutes.discussion.length,
      body: (
        <div className="discussion">
          {minutes.discussion.map((item, index) => (
            <article key={index}>
              <h3>
                <Cited at={item.at}>
                  {index + 1}. {item.heading || t("Pembahasan", "Discussion")}
                </Cited>
              </h3>
              {item.summary ? <p className="prose">{item.summary}</p> : null}
              {item.points.length > 0 ? (
                <ul className="bullets">
                  {item.points.map((point, pointIndex) => (
                    <li key={pointIndex}>
                      <Cited at={item.pointTimes?.[pointIndex]}>{point}</Cited>
                    </li>
                  ))}
                </ul>
              ) : null}
            </article>
          ))}
        </div>
      ),
    });
  }
  if (minutes.decisions.length > 0) {
    sections.push({
      id: "keputusan",
      title: t("Keputusan", "Decisions"),
      count: minutes.decisions.length,
      body: (
        <ol className="bullets">
          {minutes.decisions.map((item, index) => (
            <li key={index}>
              <Cited at={minutes.decisionTimes?.[index]}>{item}</Cited>
            </li>
          ))}
        </ol>
      ),
    });
  }
  if (minutes.actionItems.length > 0) {
    const left = minutes.actionItems.filter((item) => !item.done).length;
    sections.push({
      id: "tindak",
      title: t("Tindak lanjut", "Follow-ups"),
      count: minutes.actionItems.length,
      body: (
        <>
          <p className="muted small nums" role="status">
            {left === 0 ? t("Semua sudah selesai", "All done") : t(`${left} dari ${minutes.actionItems.length} belum selesai`, `${left} of ${minutes.actionItems.length} still open`)}
          </p>
          <ul className="actions group">
            {minutes.actionItems.map((item, index) => (
              <ActionRow key={index} item={item} onTick={(done) => tick(index, item.task, done)} />
            ))}
          </ul>
        </>
      ),
    });
  }
  if (questions.length > 0) {
    sections.push({
      id: "pertanyaan",
      title: t("Pertanyaan terbuka", "Open questions"),
      count: questions.length,
      body: (
        <ul className="bullets">
          {questions.map((item, index) => (
            <li key={index}>
              <Cited at={item.at}>{item.text}</Cited>
            </li>
          ))}
        </ul>
      ),
    });
  }
  if (minutes.summary) sections.push({ id: "rangkuman", title: t("Rangkuman", "Summary"), body: <p className="prose">{minutes.summary}</p> });
  if (hasVisualContent(meeting) || drawings.length > 0) {
    sections.push({
      id: "visual",
      title: t("Ringkasan visual", "Visual summary"),
      body: (
        <>
          {hasVisualContent(meeting) ? <VisualSummary meeting={meeting} /> : null}
          {drawings.map((image) => (
            <Figure key={image.id} image={image} wide />
          ))}
        </>
      ),
    });
  }
  sections.push(
    {
      id: "gambar",
      title: t("Dokumentasi", "Pictures"),
      count: images.length || undefined,
      link: { label: images.length > 0 ? t("Kelola gambar", "Manage pictures") : t("Tambah gambar", "Add pictures"), onClick: () => onOpenTab("gambar") },
      body:
        images.length > 0 ? (
          <div className="gallery">
            {images.map((image) => (
              <Figure key={image.id} image={image} />
            ))}
          </div>
        ) : (
          <p className="muted">{t("Belum ada gambar. Foto papan tulis atau tangkapan layar presentasi ikut masuk ke notulen dan ekspor.", "No pictures yet. Whiteboard photos and slide screenshots become part of the minutes and the exports.")}</p>
        ),
    },
    {
      id: "hadir",
      title: t("Daftar hadir", "Attendance"),
      count: attendees.length || undefined,
      link: { label: attendees.length > 0 ? t("Kelola peserta", "Manage people") : t("Tambah peserta", "Add people"), onClick: () => onOpenTab("peserta") },
      body:
        attendees.length > 0 ? (
          <div className="people">
            {attendees.map((attendee) => (
              <span key={attendee.id} className={attendee.present ? "person" : "person absent"}>
                <Avatar name={attendee.name} size="sm" />
                <span>
                  {attendee.name}
                  {attendee.role ? <span className="muted small">, {attendee.role}</span> : null}
                  {!attendee.present ? <span className="small"> {t("(tidak hadir)", "(absent)")}</span> : null}
                </span>
              </span>
            ))}
          </div>
        ) : (
          <p className="muted">{t("Daftar hadir belum diisi.", "Nobody is listed yet.")}</p>
        ),
    },
    { id: "ekspor", title: t("Ekspor", "Export"), body: <ExportPanel meeting={meeting} /> },
  );

  return (
    <div className="stack">
      {alert}
      <div className="sectionHead">
        <p className="muted small">{originOf(minutes)}</p>
        <div className="row">
          <Button variant="secondary" size="sm" onClick={onEdit}>
            <Pencil size={16} strokeWidth={1.75} aria-hidden="true" />
            {t("Ubah", "Edit")}
          </Button>
          {rewrite.length > 0 ? <DropdownMenu label={t("Versi lain", "Other version")} items={rewrite} /> : null}
        </div>
      </div>
      <div className="minutesLayout withContents">
        <div className="minutes">
          {sections.map((section) => (
            <section key={section.id} id={`m-${section.id}`} className="minutesSection" aria-labelledby={`mt-${section.id}`}>
              <div className="sectionHead">
                <h2 id={`mt-${section.id}`}>{section.title}</h2>
                {section.link ? (
                  <button type="button" className="linkButton" onClick={section.link.onClick}>
                    {section.link.label}
                  </button>
                ) : null}
              </div>
              {section.body}
            </section>
          ))}
        </div>
        <nav className="contents" aria-label={t("Isi notulen", "Contents")}>
          {sections.map((section) => (
            <button key={section.id} type="button" onClick={() => document.getElementById(`m-${section.id}`)?.scrollIntoView({ block: "start" })}>
              {section.title}
              {section.count ? <span>{section.count}</span> : null}
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
}

/** The same drawing that goes into the exported files, shown on a canvas. */
function VisualSummary({ meeting }: { meeting: Meeting }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let cancelled = false;
    const draw = () => {
      if (!cancelled && canvas.current) drawVisualSummary(canvas.current, meeting, documentLanguage(meeting));
    };
    draw();
    // Draw again once the web fonts are in, so the text is set in the right face.
    void document.fonts?.ready.then(draw);
    return () => {
      cancelled = true;
    };
  }, [meeting]);
  return <canvas ref={canvas} className="visual" role="img" aria-label={t(`Ringkasan visual rapat ${titleOf(meeting)}`, `Visual summary of ${titleOf(meeting)}`)} />;
}

export function Figure({ image, wide = false }: { image: Asset; wide?: boolean }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const objectUrl = URL.createObjectURL(image.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [image.blob]);
  return (
    <figure className={wide ? "figure wide" : "figure"}>
      {url ? <img src={url} alt={image.caption || image.name} loading="lazy" /> : <div className="visual" style={{ aspectRatio: wide ? "16 / 9" : "4 / 3" }} />}
      {image.caption ? <figcaption>{image.caption}</figcaption> : null}
    </figure>
  );
}

function ActionRow({ item, onTick }: { item: ActionItem; onTick: (done: boolean) => void }) {
  const { chip, passage } = useCitation(item.at);
  return (
    <li className="action">
      <label className="checkTarget">
        <input type="checkbox" className="check" checked={item.done ?? false} onChange={(event) => onTick(event.target.checked)} aria-label={t(`Selesai: ${item.task}`, `Done: ${item.task}`)} />
      </label>
      <div className="task">
        <span className={item.done ? "isDone" : undefined}>{item.task}</span>
        {chip}
      </div>
      <span className="who">{item.owner || t("Belum ada penanggung jawab", "No owner yet")}</span>
      <span className="when">{item.due || t("Tanpa tenggat", "No due date")}</span>
      {passage}
    </li>
  );
}
