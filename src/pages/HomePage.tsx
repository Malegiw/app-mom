import { useMemo, useState, useSyncExternalStore } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { ChevronRight, Mic } from "lucide-react";
import { Button } from "@/components/arc/button/button";
import { EmptyState } from "@/components/arc/empty-state/empty-state";
import { SearchField } from "@/components/arc/search-field/search-field";
import { Skeleton } from "@/components/arc/skeleton/skeleton";
import { Highlight } from "@/components/Highlight";
import { MiniLine } from "@/components/MeetingLine";
import { useRecordNow, useRecorder } from "@/components/recorder/RecorderProvider";
import { addAsset, db, editMeeting } from "@/lib/db";
import { formatClock, formatDate, formatDuration, formatMonth } from "@/lib/format";
import { formatNumber, platformLabel, t, titleOf } from "@/lib/i18n";
import { buildSampleMeeting, drawSampleImage, sampleImageCaption } from "@/lib/sample";
import { openActions, searchMeetings, stageOf, type MeetingHit, type MeetingStage, type OpenAction } from "@/lib/search";
import type { Meeting } from "@/lib/types";

/** Beside the meetings there is room for four follow-ups. Above them, two leave the search in sight. */
const SIDE_BY_SIDE = "(min-width: 1180px)";
const FEW_BESIDE = 4;
const FEW_ABOVE = 2;

function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", notify);
      return () => media.removeEventListener("change", notify);
    },
    () => window.matchMedia(query).matches,
  );
}

const stageLabel = (stage: MeetingStage | "all"): string =>
  ({
    all: t("Semua", "All"),
    minutes: t("Sudah ada notulen", "With minutes"),
    transcript: t("Belum ada notulen", "Without minutes"),
    draft: t("Belum ada transkrip", "No transcript yet"),
  })[stage];

export function HomePage() {
  const navigate = useNavigate();
  const { recordNow } = useRecordNow();
  const meetings = useLiveQuery(async () => (await db.meetings.toArray()).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt), []);
  const [query, setQuery] = useState("");
  const [stage, setStage] = useState<MeetingStage | "all">("all");
  const [loadingSample, setLoadingSample] = useState(false);

  const hits = useMemo(() => searchMeetings(meetings ?? [], query, stage), [meetings, query, stage]);
  const actions = useMemo(() => openActions(meetings ?? []), [meetings]);
  const counts = useMemo(() => {
    const total: Record<MeetingStage, number> = { minutes: 0, transcript: 0, draft: 0 };
    for (const meeting of meetings ?? []) total[stageOf(meeting)] += 1;
    return total;
  }, [meetings]);
  const seconds = useMemo(() => (meetings ?? []).reduce((sum, meeting) => sum + meeting.durationSec, 0), [meetings]);

  async function openSample() {
    setLoadingSample(true);
    try {
      const sample = buildSampleMeeting();
      await db.meetings.add(sample);
      const picture = await drawSampleImage();
      await addAsset({ meetingId: sample.id, kind: "image", name: t("papan-tulis.jpg", "whiteboard.jpg"), mime: "image/jpeg", blob: picture.blob, caption: sampleImageCaption(), width: picture.width, height: picture.height });
      navigate(`/rapat/${sample.id}`);
    } finally {
      setLoadingSample(false);
    }
  }

  if (meetings === undefined) {
    return (
      <main className="page" aria-busy="true">
        <h1 className="pageTitle">{t("Rapat", "Meetings")}</h1>
        <Skeleton label={t("Memuat daftar rapat", "Loading meetings")} lines={4} />
      </main>
    );
  }

  if (meetings.length === 0) {
    return (
      <main className="page">
        <h1 className="pageTitle">{t("Rapat", "Meetings")}</h1>
        <EmptyState
          title={t("Belum ada rapat", "No meetings yet")}
          description={t(
            "Ketuk Rekam sekarang dan letakkan perangkat di meja. Notula mencatat ucapan, lalu Claude menyusun notulennya.",
            "Tap Record now and put the device on the table. Notula writes down what is said, then Claude writes the minutes.",
          )}
          action={
            <div className="row" style={{ justifyContent: "center" }}>
              <Button className="tone-voice" onClick={recordNow}>
                <Mic size={18} strokeWidth={1.75} aria-hidden="true" />
                {t("Rekam sekarang", "Record now")}
              </Button>
              <Button variant="secondary" onClick={() => void openSample()} loading={loadingSample}>
                {t("Buka rapat contoh", "Open a sample meeting")}
              </Button>
            </div>
          }
        />
      </main>
    );
  }

  const stages = (["minutes", "transcript", "draft"] as const).filter((item) => counts[item] > 0);
  // Grouping by month only helps while browsing. Search results are few and stand on their own.
  const months: { title: string; hits: MeetingHit[] }[] = [];
  for (const hit of hits) {
    const title = query.trim() ? "" : formatMonth(hit.meeting.date);
    if (months.at(-1)?.title === title) months.at(-1)!.hits.push(hit);
    else months.push({ title, hits: [hit] });
  }
  const showActions = actions.length > 0 && !query.trim();

  return (
    <main className="page">
      <div>
        <h1 className="pageTitle">{t("Rapat", "Meetings")}</h1>
        <p className="lede nums">
          {t(`${formatNumber(meetings.length)} rapat`, `${formatNumber(meetings.length)} ${meetings.length === 1 ? "meeting" : "meetings"}`)}
          {seconds >= 60 ? t(`, ${formatDuration(seconds)} terekam`, `, ${formatDuration(seconds)} recorded`) : ""}
        </p>
      </div>

      <div className={showActions ? "homeBody split" : "homeBody"}>
        {showActions ? <OpenActions actions={actions} /> : null}

        <section className="stack" aria-label={t("Daftar rapat", "List of meetings")}>
          <SearchField label={t("Cari di semua rapat", "Search all meetings")} placeholder={t("Kata, nama, atau topik", "A word, a name, or a topic")} value={query} onValueChange={setQuery} />
          {stages.length > 1 ? (
            <div className="chips" role="group" aria-label={t("Saring rapat", "Filter meetings")}>
              {(["all", ...stages] as const).map((item) => (
                <button key={item} type="button" className="chip" aria-pressed={stage === item} onClick={() => setStage(item)}>
                  {stageLabel(item)}
                  <span className="nums">{formatNumber(item === "all" ? meetings.length : counts[item])}</span>
                </button>
              ))}
            </div>
          ) : null}

          {hits.length === 0 ? (
            <EmptyState
              title={t("Tidak ada rapat yang cocok", "No matching meetings")}
              description={query.trim() ? t(`Tidak ada judul, notulen, atau ucapan dengan "${query.trim()}".`, `No title, minutes, or speech contains "${query.trim()}".`) : t("Tidak ada rapat dengan saringan ini.", "No meetings match this filter.")}
              action={
                <Button
                  variant="secondary"
                  onClick={() => {
                    setQuery("");
                    setStage("all");
                  }}
                >
                  {t("Tampilkan semua rapat", "Show all meetings")}
                </Button>
              }
            />
          ) : (
            months.map((month) => (
              <div key={month.title || "hasil"} className="stack tight">
                {month.title ? (
                  <h2 className="monthTitle">{month.title}</h2>
                ) : (
                  <p className="monthTitle" role="status">
                    {t(`${formatNumber(hits.length)} rapat cocok`, `${formatNumber(hits.length)} ${hits.length === 1 ? "meeting matches" : "meetings match"}`)}
                  </p>
                )}
                <div className="group">
                  {month.hits.map((hit) => (
                    <MeetingRow key={hit.meeting.id} hit={hit} query={query} />
                  ))}
                </div>
              </div>
            ))
          )}
        </section>
      </div>
    </main>
  );
}

function rowMeta(meeting: Meeting): string {
  const people = meeting.attendees.filter((person) => person.name.trim()).length;
  return [
    `${formatDate(meeting.date, false)}${meeting.startTime ? ` ${meeting.startTime}` : ""}`,
    platformLabel(meeting.platform),
    meeting.durationSec >= 60 ? formatDuration(meeting.durationSec) : "",
    people > 0 ? t(`${people} peserta`, people === 1 ? "1 person" : `${people} people`) : "",
    meeting.isSample ? t("contoh", "sample") : "",
  ]
    .filter(Boolean)
    .join(", ");
}

function MeetingRow({ hit, query }: { hit: MeetingHit; query: string }) {
  const { meeting, snippet } = hit;
  const { recorder } = useRecorder();
  const stage = stageOf(meeting);
  const target = snippet ? (snippet.from === "transcript" ? `?tab=transkrip${snippet.at !== null ? `&t=${Math.floor(snippet.at)}` : ""}` : "?tab=notulen") : "";
  return (
    <Link to={`/rapat/${meeting.id}${target}`} className="meetingRow">
      <div className="grow">
        <div className="meetingName">
          <h3>
            <Highlight text={titleOf(meeting)} query={query} />
          </h3>
        </div>
        <p className="meetingMeta nums">
          {rowMeta(meeting)}
          {recorder.meetingId === meeting.id ? (
            <>
              {". "}
              <strong className="nowRecording">{t("Sedang direkam", "Recording now")}</strong>
            </>
          ) : stage === "minutes" ? null : (
            <>
              {". "}
              <strong>{stageLabel(stage)}</strong>
            </>
          )}
        </p>
        {snippet ? (
          <p className="snippet">
            {snippet.at !== null ? <span className="nums">{formatClock(snippet.at)} </span> : null}
            <Highlight text={snippet.text} query={query} />
          </p>
        ) : null}
      </div>
      <MiniLine meeting={meeting} />
      <ChevronRight size={18} strokeWidth={1.75} aria-hidden="true" />
    </Link>
  );
}

/** What was agreed and is not done yet, from every meeting. */
function OpenActions({ actions }: { actions: OpenAction[] }) {
  const [all, setAll] = useState(false);
  const few = useMedia(SIDE_BY_SIDE) ? FEW_BESIDE : FEW_ABOVE;
  const shown = all ? actions : actions.slice(0, few);
  return (
    <section className="homeAside stack tight" aria-labelledby="belum-selesai">
      <h2 id="belum-selesai" className="monthTitle">
        {t("Tindak lanjut yang belum selesai", "Open follow-ups")} <span className="nums">({formatNumber(actions.length)})</span>
      </h2>
      <div className="group">
        {shown.map(({ meeting, index }) => {
          const item = meeting.minutes!.actionItems[index];
          const details = [item.owner, item.due].filter((part) => part.trim()).join(", ");
          return (
            <div key={`${meeting.id}-${index}-${item.task}`} className="todo">
              <label className="checkTarget">
                <input
                  type="checkbox"
                  className="check"
                  checked={false}
                  onChange={() =>
                    void editMeeting(meeting.id, (current) => {
                      const target = current.minutes?.actionItems[index];
                      if (target && target.task === item.task) target.done = true;
                    })
                  }
                  aria-label={t(`Tandai selesai: ${item.task}`, `Mark as done: ${item.task}`)}
                />
              </label>
              <div>
                <p>{item.task}</p>
                <p className="small muted">
                  {details ? `${details}. ` : ""}
                  <Link to={`/rapat/${meeting.id}?tab=notulen`}>{titleOf(meeting)}</Link>
                </p>
              </div>
            </div>
          );
        })}
      </div>
      {actions.length > few ? (
        <div>
          <button type="button" className="linkButton" onClick={() => setAll((value) => !value)} aria-expanded={all}>
            {all ? t("Tampilkan lebih sedikit", "Show fewer") : t(`Tampilkan semua ${formatNumber(actions.length)}`, `Show all ${formatNumber(actions.length)}`)}
          </button>
        </div>
      ) : null}
    </section>
  );
}
