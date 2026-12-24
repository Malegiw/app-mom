import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Check, Download, ExternalLink, Pause, Pencil, Play, Plus, Trash2, UserPen, X } from "lucide-react";
import { Alert } from "@/components/arc/alert/alert";
import { Button } from "@/components/arc/button/button";
import { ConfirmMorph } from "@/components/arc/confirm-morph/confirm-morph";
import { Dialog, DialogContent } from "@/components/arc/dialog/dialog";
import { DropdownMenu } from "@/components/arc/dropdown-menu/dropdown-menu";
import { Input } from "@/components/arc/input/input";
import { SearchField } from "@/components/arc/search-field/search-field";
import { Highlight } from "@/components/Highlight";
import { MarkIcon } from "@/components/recorder/MarkIcon";
import { useRecorder } from "@/components/recorder/RecorderProvider";
import { useToast } from "@/components/Toaster";
import { holdPage } from "@/lib/activity";
import { deleteAsset, editMeeting, removeMark, replaceSourceSegments } from "@/lib/db";
import { downloadBlob } from "@/lib/export";
import { formatBytes, formatClock, formatDuration } from "@/lib/format";
import { formatNumber, markLabel, t, uiLang } from "@/lib/i18n";
import { isNative } from "@/lib/native";
import { usePlayer, usePlayerValue } from "@/lib/player";
import { filterSegments } from "@/lib/search";
import { videoHasWords } from "@/lib/importJobs";
import { useSettings } from "@/lib/settings";
import { transcribeAudio } from "@/lib/stt";
import { segmentAt } from "@/lib/timeline";
import { namesIn, transcribe, useSpeechWorker } from "@/lib/transcribe";
import { fromTimedText, segmentsToText, uniqueSpeakers, wordCount } from "@/lib/transcript";
import type { Asset, Lang, Mark, Meeting, MeetingVideo, Segment } from "@/lib/types";
import { watchUrl, youtubeLabel, youtubeUrl } from "@/lib/youtube";
import { CapturePanel } from "./CapturePanel";

/** A moment to show in the transcript. A new key asks again for the same moment. */
export interface Jump {
  at: number;
  key: number;
}

const ICON = { size: 16, strokeWidth: 1.75, "aria-hidden": true } as const;
const NO_MARKS: Mark[] = [];

interface TranscriptTabProps {
  meeting: Meeting;
  audios: Asset[];
  jump: Jump | null;
  /** Plays the recording from a moment. Null while recording. */
  onListen: ((at: number) => boolean) | null;
}

export function TranscriptTab({ meeting, audios, jump, onListen }: TranscriptTabProps) {
  const { recorder } = useRecorder();
  const [adding, setAdding] = useState(false);
  const hasText = meeting.segments.length > 0;
  const recordingHere = recorder.meetingId === meeting.id;
  const showCapture = !hasText || adding || recordingHere;
  // Before its words arrive, a video is shown by the panel that asks for them.
  const videos = (meeting.videos ?? []).filter((video) => videoHasWords(meeting, video));

  return (
    <div className="stack loose">
      {showCapture ? (
        <section className="stack" aria-labelledby="tambah-transkrip">
          <div className="sectionHead">
            <div>
              <h2 id="tambah-transkrip" className="sectionTitle">
                {recordingHere ? t("Merekam rapat", "Recording the meeting") : hasText ? t("Tambah transkrip", "Add to the transcript") : t("Mulai dari transkrip", "Start with a transcript")}
              </h2>
              {hasText || recordingHere ? null : <p className="muted small">{t("Rekam rapat sekarang, impor dari Teams atau Zoom, ambil dari video YouTube, atau tempel catatan.", "Record the meeting now, import from Teams or Zoom, take it from a YouTube video, or paste your notes.")}</p>}
            </div>
            {hasText && !recordingHere ? (
              <Button variant="ghost" size="sm" onClick={() => setAdding(false)}>
                {t("Tutup", "Close")}
              </Button>
            ) : null}
          </div>
          <CapturePanel meeting={meeting} />
        </section>
      ) : null}

      {hasText ? <TranscriptText meeting={meeting} jump={jump} playable={onListen !== null && audios.length > 0} onListen={onListen} onAdd={showCapture ? null : () => setAdding(true)} /> : null}

      {audios.length > 0 && !recordingHere ? (
        <section className="stack tight" aria-labelledby="rekaman">
          <h2 id="rekaman" className="sectionTitle">
            {t("Rekaman audio", "Audio recordings")}
          </h2>
          <div className="group">
            {audios.map((audio) => (
              <AudioRow key={audio.id} audio={audio} meeting={meeting} playable={onListen !== null} />
            ))}
          </div>
        </section>
      ) : null}

      {videos.length > 0 ? (
        <section className="stack tight" aria-labelledby="video">
          <h2 id="video" className="sectionTitle">
            {t("Video YouTube", "YouTube videos")}
          </h2>
          <div className="group">
            {videos.map((video) => (
              <VideoRow key={video.source} video={video} meeting={meeting} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function VideoRow({ video, meeting }: { video: MeetingVideo; meeting: Meeting }) {
  const times = meeting.segments.flatMap((segment) => (segment.source === video.source && segment.start !== null ? [segment.start - video.offsetSec] : []));
  return (
    <div className="audioRow">
      <div style={{ flex: "1 1 180px", minWidth: 0 }}>
        <strong style={{ overflowWrap: "anywhere" }}>{youtubeLabel(video.id)}</strong>
        <p className="muted small">{times.length > 0 ? t("Ketuk waktu di transkrip untuk menonton bagian itu.", "Tap a time in the transcript to watch that part.") : t("Transkripnya tidak membawa waktu.", "Its transcript carries no times.")}</p>
      </div>
      <div className="row">
        <Button variant="secondary" size="sm" onClick={() => window.open(youtubeUrl(video.id), "_blank", "noopener")}>
          <ExternalLink {...ICON} />
          {t("Buka video", "Open video")}
        </Button>
        <ConfirmMorph
          label={t("Lepas tautan", "Remove link")}
          prompt={t("Lepas tautan video ini?", "Remove this video link?")}
          confirmLabel={t("Lepas", "Remove")}
          onConfirm={() =>
            editMeeting(meeting.id, (current) => {
              current.videos = (current.videos ?? []).filter((item) => item.source !== video.source);
            })
          }
        />
      </div>
    </div>
  );
}

function TranscriptText({ meeting, jump, playable, onListen, onAdd }: { meeting: Meeting; jump: Jump | null; playable: boolean; onListen: ((at: number) => boolean) | null; onAdd: (() => void) | null }) {
  const notify = useToast();
  const { segments } = meeting;
  const [query, setQuery] = useState("");
  const [speaker, setSpeaker] = useState<string | null>(null);
  const [marked, setMarked] = useState(false);
  const [renaming, setRenaming] = useState(false);
  /** While naming speakers: the name each tapped passage gets. Null when not naming. */
  const [assigning, setAssigning] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);

  const speakers = useMemo(() => uniqueSpeakers(segments), [segments]);
  const marksOf = useMemo(() => {
    const map = new Map<string, Mark[]>();
    for (const mark of meeting.marks ?? []) {
      const segment = segmentAt(segments, mark.at) ?? segments[0];
      if (segment) map.set(segment.id, [...(map.get(segment.id) ?? []), mark]);
    }
    return map;
  }, [segments, meeting.marks]);

  // A filter whose last match is gone would leave an empty page with no visible reason.
  const activeSpeaker = speaker !== null && speakers.includes(speaker) ? speaker : null;
  const onlyMarked = marked && marksOf.size > 0;
  const shown = useMemo(() => filterSegments(segments, { query, speaker: activeSpeaker, marked: onlyMarked }, new Set(marksOf.keys())), [segments, query, activeSpeaker, onlyMarked, marksOf]);
  const filtering = shown.length !== segments.length || query.trim() !== "";

  const playing = usePlayerValue((state) => (state.trackId ? (segmentAt(segments, state.at)?.id ?? null) : null));

  // Show the passage that was asked for, whatever the filters were hiding.
  const target = jump ? (segmentAt(segments, jump.at)?.id ?? segments[0]?.id ?? null) : null;
  useEffect(() => {
    if (!jump || !target) return;
    setQuery("");
    setSpeaker(null);
    setMarked(false);
    setFlash(target);
    const show = () => list.current?.querySelector(`[data-segment="${CSS.escape(target)}"]`)?.scrollIntoView({ block: "center" });
    // Twice: once right away, and once after the tab has settled at its full height.
    const first = window.requestAnimationFrame(show);
    const second = window.setTimeout(show, 450);
    const rest = window.setTimeout(() => setFlash(null), 3000);
    return () => {
      window.cancelAnimationFrame(first);
      window.clearTimeout(second);
      window.clearTimeout(rest);
    };
    // Only a new request moves the page. New words arriving in the transcript do not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jump?.key]);

  const save = useCallback(
    (id: string, patch: Partial<Pick<Segment, "speaker" | "text">>) =>
      editMeeting(meeting.id, (current) => {
        current.segments = current.segments.map((segment) => (segment.id === id ? { ...segment, ...patch, edited: true } : segment));
      }),
    [meeting.id],
  );
  const remove = useCallback(
    (id: string) =>
      editMeeting(meeting.id, (current) => {
        current.segments = current.segments.filter((segment) => segment.id !== id);
      }),
    [meeting.id],
  );
  const unmark = useCallback((markId: string) => void removeMark(meeting.id, markId), [meeting.id]);
  // A second tap gives a passage back the name it had before.
  const names = useRef(new Map<string, string>());
  const assign = useCallback(
    (id: string, current: string) => {
      if (current !== assigning) names.current.set(id, current);
      void save(id, { speaker: current === assigning ? (names.current.get(id) ?? "") : (assigning ?? "") });
    },
    [save, assigning],
  );

  async function copy() {
    const text = segmentsToText(filtering ? shown : segments);
    try {
      await navigator.clipboard.writeText(text);
      notify(t("Transkrip tersalin", "Transcript copied"));
    } catch {
      notify(t("Browser menolak menyalin", "The browser refused to copy"));
    }
  }

  const lang = uiLang();
  const words = formatNumber(wordCount(segments));
  return (
    <section className="stack" aria-labelledby="isi-transkrip">
      <div className="sectionHead">
        <div>
          <h2 id="isi-transkrip" className="sectionTitle">
            {t("Transkrip", "Transcript")}
          </h2>
          <p className="muted small nums" role="status">
            {filtering
              ? t(`${formatNumber(shown.length)} dari ${formatNumber(segments.length)} bagian`, `${formatNumber(shown.length)} of ${formatNumber(segments.length)} passages`)
              : [t(`${words} kata`, `${words} words`), meeting.durationSec >= 60 ? formatDuration(meeting.durationSec) : "", speakers.length > 0 ? t(`${speakers.length} pembicara`, `${speakers.length} ${speakers.length === 1 ? "speaker" : "speakers"}`) : ""].filter(Boolean).join(", ")}
          </p>
        </div>
        <div className="row">
          {onAdd ? (
            <Button variant="secondary" size="sm" onClick={onAdd}>
              <Plus {...ICON} />
              {t("Tambah", "Add")}
            </Button>
          ) : null}
          <Button variant="secondary" size="sm" aria-pressed={assigning !== null} onClick={() => setAssigning((value) => (value === null ? (speakers[0] ?? "") : null))}>
            <UserPen {...ICON} />
            {t("Tandai pembicara", "Name speakers")}
          </Button>
          <DropdownMenu
            label={t("Lainnya", "More")}
            items={[
              { label: filtering ? t("Salin yang tampil", "Copy what is shown") : t("Salin transkrip", "Copy transcript"), onSelect: () => void copy() },
              { label: t("Ganti nama pembicara", "Rename speakers"), onSelect: () => setRenaming(true), disabled: speakers.length === 0 },
            ]}
          />
        </div>
      </div>

      <div className="transcriptTools">
        <SearchField label={t("Cari di transkrip", "Search the transcript")} placeholder={t("Kata atau nama", "A word or a name")} value={query} onValueChange={setQuery} />
        {speakers.length > 1 || marksOf.size > 0 ? (
          <div className="chips" role="group" aria-label={t("Saring transkrip", "Filter the transcript")}>
            {marksOf.size > 0 ? (
              <button type="button" className="chip" aria-pressed={onlyMarked} onClick={() => setMarked(!onlyMarked)}>
                <MarkIcon kind="important" />
                {t("Ditandai", "Marked")}
                <span className="nums">{marksOf.size}</span>
              </button>
            ) : null}
            {speakers.length > 1
              ? speakers.map((name) => (
                  <button key={name} type="button" className="chip" aria-pressed={activeSpeaker === name} onClick={() => setSpeaker(activeSpeaker === name ? null : name)}>
                    <span className="clip">{name}</span>
                  </button>
                ))
              : null}
          </div>
        ) : null}
      </div>

      {assigning !== null ? <SpeakerPicker meeting={meeting} speakers={speakers} value={assigning} onChange={setAssigning} onDone={() => setAssigning(null)} /> : null}

      {shown.length > 0 ? (
        <div className="group" ref={list}>
          {shown.map((segment) => (
            <SegmentRow
              key={segment.id}
              segment={segment}
              marks={marksOf.get(segment.id) ?? NO_MARKS}
              active={segment.id === flash || segment.id === playing}
              query={query}
              lang={lang}
              onListen={playable ? onListen : null}
              watch={watchUrl(segment, meeting.videos)}
              onAssign={assigning ? assign : null}
              onSave={save}
              onRemove={remove}
              onUnmark={unmark}
            />
          ))}
        </div>
      ) : (
        <p className="muted">{t("Tidak ada bagian yang cocok.", "No passages match.")}</p>
      )}

      {filtering || assigning !== null ? null : (
        <div>
          <ConfirmMorph
            label={t("Hapus transkrip", "Delete transcript")}
            prompt={t("Hapus seluruh transkrip?", "Delete the whole transcript?")}
            confirmLabel={t("Hapus", "Delete")}
            onConfirm={() =>
              editMeeting(meeting.id, (current) => {
                current.segments = [];
              })
            }
          />
        </div>
      )}

      <Dialog open={renaming} onOpenChange={setRenaming}>
        <DialogContent title={t("Ganti nama pembicara", "Rename speakers")} description={t("Nama baru berlaku untuk semua ucapan pembicara itu.", "The new name applies to everything that speaker said.")}>
          <RenameSpeakers meeting={meeting} speakers={speakers} onDone={() => setRenaming(false)} />
        </DialogContent>
      </Dialog>
    </section>
  );
}

/** Whisper writes down words, not who said them. Pick a name here, then tap the passages that person spoke. */
function SpeakerPicker({ meeting, speakers, value, onChange, onDone }: { meeting: Meeting; speakers: string[]; value: string; onChange: (name: string) => void; onDone: () => void }) {
  const [typed, setTyped] = useState("");
  const [added, setAdded] = useState<string[]>([]);
  const names = [...new Set([...meeting.attendees.map((person) => person.name.trim()), ...speakers, ...added].filter(Boolean))];

  return (
    <div className="pickBar">
      <div className="sectionHead">
        <p className="small" role="status">
          {value ? t(`Ketuk setiap bagian yang diucapkan ${value}. Ketuk lagi untuk membatalkan.`, `Tap every passage spoken by ${value}. Tap again to undo.`) : t("Pilih atau tulis nama pembicara.", "Choose or type a speaker's name.")}
        </p>
        <Button size="sm" className="tone-accent" onClick={onDone}>
          {t("Selesai", "Done")}
        </Button>
      </div>
      <form
        className="chips"
        onSubmit={(event) => {
          event.preventDefault();
          const name = typed.trim();
          if (!name) return;
          setAdded((current) => [...current, name]);
          setTyped("");
          onChange(name);
        }}
      >
        {names.map((name) => (
          <button key={name} type="button" className="chip" aria-pressed={name === value} onClick={() => onChange(name)}>
            <span className="clip">{name}</span>
          </button>
        ))}
        <input className="bareInput nameInput" aria-label={t("Nama baru", "New name")} placeholder={t("Nama baru", "New name")} value={typed} onChange={(event) => setTyped(event.target.value)} enterKeyHint="done" />
        {typed.trim() ? (
          <Button size="sm" variant="secondary" type="submit">
            {t("Pakai", "Use")}
          </Button>
        ) : null}
      </form>
    </div>
  );
}

interface SegmentRowProps {
  segment: Segment;
  marks: Mark[];
  active: boolean;
  query: string;
  /** Not read, only compared: a new interface language redraws the row. */
  lang: Lang;
  onListen: ((at: number) => boolean) | null;
  /** The same moment in the video this passage was copied from. */
  watch: string | null;
  onAssign: ((id: string, current: string) => void) | null;
  onSave: (id: string, patch: Pick<Segment, "speaker" | "text">) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
  onUnmark: (markId: string) => void;
}

// The database hands out new objects on every change, so rows compare what they show instead.
const sameRow = (a: SegmentRowProps, b: SegmentRowProps) =>
  a.segment.id === b.segment.id &&
  a.segment.text === b.segment.text &&
  a.segment.speaker === b.segment.speaker &&
  a.segment.start === b.segment.start &&
  a.active === b.active &&
  a.query === b.query &&
  a.lang === b.lang &&
  a.onListen === b.onListen &&
  a.watch === b.watch &&
  a.onAssign === b.onAssign &&
  a.onSave === b.onSave &&
  a.marks.length === b.marks.length &&
  a.marks.every((mark, index) => mark.id === b.marks[index].id);

const SegmentRow = memo(function SegmentRow({ segment, marks, active, query, onListen, watch, onAssign, onSave, onRemove, onUnmark }: SegmentRowProps) {
  const [draft, setDraft] = useState<{ speaker: string; text: string } | null>(null);
  const { start } = segment;
  const time =
    start === null ? null : watch ? (
      <a className="segTime" href={watch} target="_blank" rel="noreferrer" aria-label={t(`Tonton dari ${formatClock(start)}`, `Watch from ${formatClock(start)}`)}>
        {formatClock(start)}
      </a>
    ) : onListen ? (
      <button type="button" className="segTime" onClick={() => onListen(start)} aria-label={t(`Dengarkan dari ${formatClock(start)}`, `Listen from ${formatClock(start)}`)}>
        {formatClock(start)}
      </button>
    ) : (
      <span className="segTime">{formatClock(start)}</span>
    );

  if (draft) {
    return (
      <div className="segment" data-segment={segment.id} data-editing="">
        {time ?? <span />}
        <div className="segEdit">
          <input className="bareInput" aria-label={t("Nama pembicara", "Speaker")} placeholder={t("Nama pembicara", "Speaker")} value={draft.speaker} onChange={(event) => setDraft({ ...draft, speaker: event.target.value })} />
          <textarea className="bareTextarea" aria-label={t("Ucapan", "What was said")} rows={Math.min(10, Math.max(4, Math.ceil(draft.text.length / 60)))} value={draft.text} onChange={(event) => setDraft({ ...draft, text: event.target.value })} />
          {marks.length > 0 ? (
            <div className="chips">
              {marks.map((mark) => (
                <button key={mark.id} type="button" className="chip" onClick={() => onUnmark(mark.id)} aria-label={t(`Hapus tanda ${markLabel(mark.kind)}`, `Remove the mark ${markLabel(mark.kind)}`)}>
                  <MarkIcon kind={mark.kind} />
                  {markLabel(mark.kind)}
                  <X {...ICON} />
                </button>
              ))}
            </div>
          ) : null}
          <div className="row">
            <Button
              size="sm"
              className="tone-accent"
              disabled={!draft.text.trim()}
              onClick={async () => {
                await onSave(segment.id, { speaker: draft.speaker.trim(), text: draft.text.trim() });
                setDraft(null);
              }}
            >
              <Check {...ICON} />
              {t("Simpan", "Save")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
              {t("Batal", "Cancel")}
            </Button>
          </div>
        </div>
        <button type="button" className="iconButton danger" onClick={() => void onRemove(segment.id)} aria-label={t("Hapus bagian ini", "Delete this passage")}>
          <Trash2 size={18} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
    );
  }

  const body = (
    <>
      {segment.speaker || marks.length > 0 ? (
        <span className="segHead">
          {segment.speaker ? (
            <span className="segSpeaker">
              <Highlight text={segment.speaker} query={query} />
            </span>
          ) : null}
          {marks.map((mark) => (
            <span key={mark.id} className="segMark">
              <MarkIcon kind={mark.kind} size={14} />
              {markLabel(mark.kind)}
            </span>
          ))}
        </span>
      ) : null}
      <span className="segText">
        <Highlight text={segment.text} query={query} />
      </span>
    </>
  );

  return (
    <div className={onAssign ? "segment pick" : "segment"} data-segment={segment.id} data-active={active || undefined}>
      {time ?? <span />}
      {onAssign ? (
        <button type="button" className="segBody segPick" onClick={() => onAssign(segment.id, segment.speaker.trim())}>
          {body}
        </button>
      ) : (
        <div className="segBody">{body}</div>
      )}
      {onAssign ? null : (
        <button type="button" className="iconButton" onClick={() => setDraft({ speaker: segment.speaker, text: segment.text })} aria-label={t("Ubah bagian ini", "Edit this passage")}>
          <Pencil {...ICON} />
        </button>
      )}
    </div>
  );
}, sameRow);

function RenameSpeakers({ meeting, speakers, onDone }: { meeting: Meeting; speakers: string[]; onDone: () => void }) {
  const [names, setNames] = useState<Record<string, string>>(() => Object.fromEntries(speakers.map((name) => [name, name])));

  async function save() {
    const map = new Map(Object.entries(names).map(([from, to]) => [from, to.trim() || from]));
    await editMeeting(meeting.id, (current) => {
      current.segments = current.segments.map((segment) => {
        const name = map.get(segment.speaker.trim());
        return name && name !== segment.speaker ? { ...segment, speaker: name, edited: true } : segment;
      });
    });
    onDone();
  }

  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {speakers.map((name) => (
        <Input key={name} label={name} value={names[name] ?? name} onChange={(event) => setNames((current) => ({ ...current, [name]: event.target.value }))} />
      ))}
      <div className="formActions">
        <Button type="button" variant="ghost" onClick={onDone}>
          {t("Batal", "Cancel")}
        </Button>
        <Button type="submit" className="tone-accent">
          {t("Simpan nama", "Save names")}
        </Button>
      </div>
    </form>
  );
}

function AudioRow({ audio, meeting, playable }: { audio: Asset; meeting: Meeting; playable: boolean }) {
  const settings = useSettings();
  const worker = useSpeechWorker(meeting.language);
  const player = usePlayer();
  const playing = usePlayerValue((state) => state.trackId === audio.id && state.playing);
  const loaded = usePlayerValue((state) => state.trackId === audio.id);
  const [working, setWorking] = useState(false);
  const [percent, setPercent] = useState(0);
  const [message, setMessage] = useState<{ tone: "danger" | "success"; text: string } | null>(null);
  const offset = audio.offsetSec ?? 0;
  const source = audio.sessionId ?? audio.id;
  const own = meeting.segments.filter((segment) => segment.source === source);

  async function read() {
    setWorking(true);
    setPercent(0);
    setMessage(null);
    const release = holdPage();
    try {
      let segments: Segment[];
      let durationSec: number;
      if (worker) {
        // By the engine or by this device: free and private, without speaker labels.
        const result = await transcribe(audio.blob, { language: meeting.language, names: namesIn(meeting), onProgress: (progress) => setPercent(progress.stage === "transcribe" ? progress.percent : 0) });
        segments = fromTimedText(result.segments, offset);
        durationSec = result.durationSec;
      } else {
        const result = await transcribeAudio(audio.blob, { apiKey: settings.elevenLabsKey, language: meeting.language, fileName: audio.name });
        segments = result.segments.map((segment) => ({ ...segment, start: segment.start === null ? null : segment.start + offset }));
        durationSec = result.durationSec;
      }
      if (segments.length === 0) {
        setMessage({ tone: "danger", text: t("Tidak ada ucapan yang terdeteksi di rekaman ini.", "No speech was found in this recording.") });
        return;
      }
      await replaceSourceSegments(meeting.id, source, segments, offset + durationSec);
      setMessage({ tone: "success", text: t(`${formatNumber(segments.length)} bagian masuk ke transkrip.`, `${formatNumber(segments.length)} passages are in the transcript.`) });
    } catch (cause) {
      setMessage({ tone: "danger", text: cause instanceof Error ? cause.message : t("Transkripsi gagal.", "Transcription failed.") });
    } finally {
      release();
      setWorking(false);
    }
  }

  const again = own.length > 0;
  const label = again ? t("Transkripsikan ulang", "Transcribe again") : t("Ubah menjadi teks", "Turn into text");
  return (
    <div>
      <div className="audioRow">
        <button type="button" className="playButton" disabled={!playable} onClick={() => (loaded ? player.toggle() : player.playAt(offset, audio.id))} aria-label={playing ? t(`Jeda ${audio.name}`, `Pause ${audio.name}`) : t(`Putar ${audio.name}`, `Play ${audio.name}`)}>
          {playing ? <Pause size={18} strokeWidth={1.75} aria-hidden="true" /> : <Play size={18} strokeWidth={1.75} aria-hidden="true" />}
        </button>
        <div style={{ flex: "1 1 180px", minWidth: 0 }}>
          <strong style={{ overflowWrap: "anywhere" }}>{audio.name}</strong>
          <p className="muted small nums">
            {formatBytes(audio.blob.size)}
            {offset > 0 ? t(`, mulai di ${formatClock(offset)}`, `, starts at ${formatClock(offset)}`) : ""}
          </p>
        </div>
        <div className="row">
          {worker || settings.elevenLabsKey ? (
            own.some((segment) => segment.edited) && !working ? (
              <ConfirmMorph label={label} prompt={t("Suntingan Anda akan terganti", "Your edits will be replaced")} confirmLabel={t("Lanjut", "Continue")} tone="neutral" onConfirm={() => void read()} />
            ) : (
              <Button variant="secondary" size="sm" onClick={() => void read()} loading={working}>
                {working && percent > 0 ? `${percent}%` : label}
              </Button>
            )
          ) : (
            <Link to="/pengaturan" className="small">
              {isNative() ? t("Siapkan transkripsi", "Set up transcription") : t("Hubungkan mesin untuk transkripsi", "Connect the engine to transcribe")}
            </Link>
          )}
          <button type="button" className="iconButton" onClick={() => downloadBlob(audio.blob, audio.name)} aria-label={t(`Unduh ${audio.name}`, `Download ${audio.name}`)}>
            <Download size={18} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <ConfirmMorph label={t("Hapus", "Delete")} prompt={t("Hapus rekaman ini?", "Delete this recording?")} confirmLabel={t("Hapus", "Delete")} onConfirm={() => deleteAsset(audio.id)} />
        </div>
      </div>
      {message ? (
        <div style={{ padding: "0 var(--space-4) var(--space-4)" }}>
          <Alert tone={message.tone} title={message.tone === "success" ? t("Transkripsi selesai", "Transcription finished") : t("Transkripsi gagal", "Transcription failed")} onDismiss={() => setMessage(null)}>
            {message.text}
          </Alert>
        </div>
      ) : null}
    </div>
  );
}
