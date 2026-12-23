import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { CalendarDays, ChevronLeft, Clock, MapPin, Pencil, Sparkles, Video } from "lucide-react";
import { Alert } from "@/components/arc/alert/alert";
import { Button } from "@/components/arc/button/button";
import { ConfirmMorph } from "@/components/arc/confirm-morph/confirm-morph";
import { DropdownMenu } from "@/components/arc/dropdown-menu/dropdown-menu";
import { EmptyState } from "@/components/arc/empty-state/empty-state";
import { Skeleton } from "@/components/arc/skeleton/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/arc/tabs/tabs";
import { AttendeesTab } from "@/components/meeting/AttendeesTab";
import { SourceContext } from "@/components/meeting/Cited";
import { useExporter } from "@/components/meeting/ExportPanel";
import { ImagesTab } from "@/components/meeting/ImagesTab";
import { MeetingDetailsDialog } from "@/components/meeting/MeetingDetailsDialog";
import { MinutesEditor } from "@/components/meeting/MinutesEditor";
import { MinutesTab } from "@/components/meeting/MinutesTab";
import { PlayerBar } from "@/components/meeting/PlayerBar";
import { TranscriptTab, type Jump } from "@/components/meeting/TranscriptTab";
import { MeetingLine } from "@/components/MeetingLine";
import { useRecorder } from "@/components/recorder/RecorderProvider";
import { useToast } from "@/components/Toaster";
import { db, deleteMeeting, listAssets, updateMeeting } from "@/lib/db";
import { useEngine } from "@/lib/engine";
import { EXPORT_INFO, type ExportKind } from "@/lib/export";
import { formatDate, formatDuration, formatTimeRange } from "@/lib/format";
import { platformLabel, t, titleOf } from "@/lib/i18n";
import { pickProvider, useMinutesGenerator } from "@/lib/minutesJobs";
import { MeetingPlayer, PlayerContext } from "@/lib/player";
import { useSettings } from "@/lib/settings";
import { emptyMinutes, type Meeting } from "@/lib/types";

const TABS = ["notulen", "transkrip", "peserta", "gambar"] as const;
type TabId = (typeof TABS)[number];
const ICON = { size: 16, strokeWidth: 1.75, "aria-hidden": true } as const;

export function MeetingPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  // `null` once the lookup has finished and found nothing; `undefined` while it is still loading.
  const meeting = useLiveQuery(async () => ({ id, found: (await db.meetings.get(id)) ?? null }), [id]);

  // While switching from one meeting to another, the query still holds the previous one for a moment.
  if (meeting === undefined || meeting.id !== id) {
    return (
      <main className="page" aria-busy="true">
        <Skeleton label={t("Memuat rapat", "Loading the meeting")} lines={5} />
      </main>
    );
  }
  if (meeting.found === null) {
    return (
      <main className="page">
        <EmptyState
          title={t("Rapat tidak ditemukan", "Meeting not found")}
          description={t("Rapat ini mungkin sudah dihapus, atau dibuat di perangkat lain. Rapat tersimpan di tiap perangkat.", "It may have been deleted, or made on another device. Each device keeps its own meetings.")}
          action={
            <Button className="tone-accent" onClick={() => navigate("/")}>
              {t("Lihat semua rapat", "Show all meetings")}
            </Button>
          }
        />
      </main>
    );
  }
  return <MeetingWorkspace key={meeting.found.id} meeting={meeting.found} />;
}

function MeetingWorkspace({ meeting }: { meeting: Meeting }) {
  const navigate = useNavigate();
  const notify = useToast();
  const settings = useSettings();
  const engine = useEngine();
  const { recorder } = useRecorder();
  const generator = useMinutesGenerator(meeting.id);
  const exporter = useExporter(meeting);
  const audios = useLiveQuery(() => listAssets(meeting.id, "audio"), [meeting.id]);
  const [player] = useState(() => new MeetingPlayer());
  const [params, setParams] = useSearchParams();
  const [editingDetails, setEditingDetails] = useState(false);
  const [editingMinutes, setEditingMinutes] = useState(false);
  const [jump, setJump] = useState<Jump | null>(() => {
    const at = Number(params.get("t"));
    return params.has("t") && Number.isFinite(at) ? { at, key: 0 } : null;
  });

  const requested = params.get("tab") as TabId | null;
  const tab: TabId = requested && TABS.includes(requested) ? requested : meeting.segments.length === 0 && !meeting.minutes ? "transkrip" : "notulen";
  const openTab = useCallback((next: string) => setParams({ tab: next }, { replace: true }), [setParams]);
  const openAt = useCallback(
    (at: number) => {
      openTab("transkrip");
      setJump((current) => ({ at, key: (current?.key ?? 0) + 1 }));
    },
    [openTab],
  );

  useEffect(() => player.setTracks(audios ?? []), [player, audios]);
  useEffect(() => () => player.close(), [player]);
  // Whatever is played would end up in the recording, so the player goes quiet while one runs.
  const recording = recorder.meetingId !== null;
  const recordingHere = recorder.meetingId === meeting.id;
  useEffect(() => {
    if (recording) player.close();
  }, [recording, player]);

  const listen = useCallback((at: number) => !recording && player.playAt(at), [player, recording]);
  const source = useMemo(() => ({ segments: meeting.segments, player: recording || !audios?.length ? null : player, onOpen: openAt }), [meeting.segments, recording, audios, player, openAt]);

  const automatic = pickProvider(engine, settings) !== null;
  const timeRange = formatTimeRange(meeting);
  const length = meeting.durationSec >= 60 ? formatDuration(meeting.durationSec) : "";

  async function runExport(kind: ExportKind) {
    const { label } = EXPORT_INFO[kind];
    notify(t(`Menyiapkan berkas ${label}`, `Preparing the ${label} file`));
    const fileName = await exporter.run(kind);
    if (fileName) notify(t(`Berkas ${label} tersimpan`, `${label} file saved`), fileName);
    else notify(t(`Berkas ${label} gagal dibuat`, `The ${label} file could not be made`), t("Coba lagi dari bagian Ekspor di tab Notulen.", "Try again from Export in the Minutes tab."));
  }

  if (editingMinutes) {
    return (
      <main className="page">
        <h1 className="meetingTitle">{t("Ubah notulen", "Edit the minutes")}</h1>
        <MinutesEditor
          minutes={meeting.minutes ?? emptyMinutes()}
          onCancel={() => setEditingMinutes(false)}
          onSave={async (minutes) => {
            await updateMeeting(meeting.id, { minutes });
            setEditingMinutes(false);
            openTab("notulen");
          }}
        />
      </main>
    );
  }

  return (
    <PlayerContext.Provider value={player}>
      <SourceContext.Provider value={source}>
        <main className="page">
          <div className="stack">
            <Link to="/" className="backLink">
              <ChevronLeft {...ICON} />
              {t("Semua rapat", "All meetings")}
            </Link>

            <div className="pageHead">
              <div className="grow">
                <h1 className="meetingTitle">{titleOf(meeting)}</h1>
                <div className="metaLine nums">
                  <span>
                    <CalendarDays {...ICON} />
                    {formatDate(meeting.date)}
                  </span>
                  {timeRange || length ? (
                    <span>
                      <Clock {...ICON} />
                      {timeRange && length ? `${timeRange} (${length})` : timeRange || length}
                    </span>
                  ) : null}
                  <span>
                    <Video {...ICON} />
                    {platformLabel(meeting.platform)}
                  </span>
                  {meeting.location ? (
                    <span>
                      <MapPin {...ICON} />
                      {meeting.location}
                    </span>
                  ) : null}
                </div>
              </div>
              <div className="headActions">
                {!meeting.minutes && meeting.segments.length > 0 && automatic && !recordingHere && !generator.working ? (
                  <Button
                    size="sm"
                    className="tone-accent"
                    onClick={() => {
                      openTab("notulen");
                      void generator.generate();
                    }}
                  >
                    <Sparkles {...ICON} />
                    {t("Buat notulen", "Write minutes")}
                  </Button>
                ) : null}
                <DropdownMenu
                  label={t("Ekspor", "Export")}
                  items={[
                    { label: "Word (.docx)", onSelect: () => void runExport("docx") },
                    { label: "Excel (.xlsx)", onSelect: () => void runExport("xlsx") },
                    { label: "PowerPoint (.pptx)", onSelect: () => void runExport("pptx") },
                  ]}
                />
                <Button size="sm" variant="secondary" onClick={() => setEditingDetails(true)}>
                  <Pencil {...ICON} />
                  {t("Ubah detail", "Edit details")}
                </Button>
              </div>
            </div>
          </div>

          {meeting.isSample ? (
            <Alert tone="info" title={t("Ini rapat contoh", "This is a sample meeting")}>
              {t("Semua nama dan isinya fiktif. Coba notulen, pencarian, dan ekspornya, lalu hapus kapan saja.", "Every name and word in it is fictional. Try the minutes, the search, and the exports, then delete it whenever you like.")}
            </Alert>
          ) : null}

          {recordingHere ? null : (
            <MeetingLine
              meeting={meeting}
              onSeek={(at) => {
                const heard = listen(at);
                if (!heard || tab === "transkrip") openAt(at);
              }}
            />
          )}

          <Tabs value={tab} onValueChange={openTab}>
            <TabsList aria-label={t("Bagian rapat", "Parts of the meeting")}>
              <TabsTrigger value="notulen">{t("Notulen", "Minutes")}</TabsTrigger>
              <TabsTrigger value="transkrip">{t("Transkrip", "Transcript")}</TabsTrigger>
              <TabsTrigger value="peserta">{t("Peserta", "People")}</TabsTrigger>
              <TabsTrigger value="gambar">{t("Gambar", "Pictures")}</TabsTrigger>
            </TabsList>
            <TabsContent value="notulen" className="tabPanel">
              <MinutesTab meeting={meeting} generator={generator} recording={recordingHere} onOpenTab={openTab} onEdit={() => setEditingMinutes(true)} />
            </TabsContent>
            <TabsContent value="transkrip" className="tabPanel">
              <TranscriptTab meeting={meeting} audios={audios ?? []} jump={jump} onListen={recording ? null : listen} />
            </TabsContent>
            <TabsContent value="peserta" className="tabPanel">
              <AttendeesTab meeting={meeting} />
            </TabsContent>
            <TabsContent value="gambar" className="tabPanel">
              <ImagesTab meeting={meeting} />
            </TabsContent>
          </Tabs>

          {recordingHere ? null : (
            <section className="stack tight" aria-labelledby="hapus-rapat" style={{ marginTop: "var(--space-8)" }}>
              <h2 id="hapus-rapat" className="sectionTitle">
                {t("Hapus rapat", "Delete the meeting")}
              </h2>
              <p className="muted small">
                {t("Transkrip, notulen, rekaman, dan gambarnya ikut terhapus dari perangkat ini dan tidak bisa dikembalikan.", "Its transcript, minutes, recordings, and pictures are deleted from this device and cannot be brought back.")}
              </p>
              <div>
                <ConfirmMorph
                  label={t("Hapus rapat ini", "Delete this meeting")}
                  prompt={t("Hapus selamanya?", "Delete forever?")}
                  confirmLabel={t("Hapus", "Delete")}
                  onConfirm={async () => {
                    player.close();
                    await deleteMeeting(meeting.id);
                    navigate("/", { replace: true });
                  }}
                />
              </div>
            </section>
          )}

          <MeetingDetailsDialog meeting={meeting} open={editingDetails} onOpenChange={setEditingDetails} />
        </main>
        {recording ? null : <PlayerBar />}
      </SourceContext.Provider>
    </PlayerContext.Provider>
  );
}
