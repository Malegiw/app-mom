import { memo, useContext, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from "react";
import { formatClock, formatDuration } from "@/lib/format";
import { markLabel, t } from "@/lib/i18n";
import { PlayerContext } from "@/lib/player";
import { meetingLength, wordsPerSlice } from "@/lib/timeline";
import type { Meeting } from "@/lib/types";
import { MarkIcon } from "./recorder/MarkIcon";

/**
 * The meeting line: a meeting drawn as a strip of time, to scale. Each bar is how much was said in
 * that stretch, silences stay empty, and marked moments stand where they happened. It is real data,
 * so it is only drawn when the transcript carries times.
 */
const SLICES = 140;
const MINI_SLICES = 28;

function Bars({ slices, className, hits }: { slices: number[]; className: string; hits?: Set<number> }) {
  return (
    <svg className={className} viewBox={`0 0 ${slices.length * 3} 100`} preserveAspectRatio="none" aria-hidden="true">
      {slices.map((value, index) => {
        const height = value === 0 ? 3 : 8 + value * 92;
        return <rect key={index} className={hits?.has(index) ? "hit" : undefined} x={index * 3 + 0.5} y={(100 - height) / 2} width={2} height={height} />;
      })}
    </svg>
  );
}

const hasTimes = (meeting: Meeting) => meeting.segments.some((segment) => segment.start !== null);

/** The line at the size of a word, for lists. */
export const MiniLine = memo(function MiniLine({ meeting }: { meeting: Meeting }) {
  const drawing = useMemo(() => {
    if (!hasTimes(meeting)) return null;
    const length = meetingLength(meeting);
    const hits = new Set((meeting.marks ?? []).map((mark) => Math.min(MINI_SLICES - 1, Math.floor((mark.at / Math.max(1, length)) * MINI_SLICES))));
    return { slices: wordsPerSlice(meeting.segments, length, MINI_SLICES), hits };
  }, [meeting]);
  return drawing ? <Bars className="miniLine" slices={drawing.slices} hits={drawing.hits} /> : <span />;
});

/** Steps of the scale under the line, from half a minute to an hour. */
function ticks(length: number): number[] {
  const step = [30, 60, 120, 300, 600, 900, 1800, 3600].find((seconds) => length / seconds <= 7) ?? 7200;
  const list: number[] = [];
  // The last tick keeps its distance from the end, so its label never runs out of the frame.
  for (let at = 0; at <= length * 0.97; at += step) list.push(at);
  return list;
}

export function MeetingLine({ meeting, onSeek }: { meeting: Meeting; onSeek: (at: number) => void }) {
  const player = useContext(PlayerContext);
  const position = useSyncExternalStore(
    player?.subscribe ?? (() => () => undefined),
    // Whole seconds are plenty for a strip this wide, and spare a redraw on every tick.
    () => (player && player.get().trackId ? Math.floor(player.get().at) : -1),
  );
  const track = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [cursor, setCursor] = useState(0);
  const length = useMemo(() => meetingLength(meeting), [meeting]);
  const slices = useMemo(() => wordsPerSlice(meeting.segments, length, SLICES), [meeting.segments, length]);
  const scale = useMemo(() => ticks(length), [length]);

  if (!hasTimes(meeting) || length < 10) return null;

  const share = (at: number) => `${(Math.min(length, Math.max(0, at)) / length) * 100}%`;
  const timeAt = (event: PointerEvent | { clientX: number }) => {
    const box = track.current?.getBoundingClientRect();
    if (!box || box.width === 0) return 0;
    return Math.min(length, Math.max(0, ((event.clientX - box.left) / box.width) * length));
  };
  const now = position >= 0 ? position : cursor;

  function onKeyDown(event: KeyboardEvent) {
    const step = event.shiftKey ? 60 : 15;
    const next = event.key === "ArrowRight" ? now + step : event.key === "ArrowLeft" ? now - step : event.key === "Home" ? 0 : event.key === "End" ? length : event.key === "Enter" ? now : null;
    if (next === null) return;
    event.preventDefault();
    const at = Math.min(length, Math.max(0, next));
    setCursor(at);
    if (event.key === "Enter" || position >= 0) onSeek(at);
  }

  return (
    <div className="meetingLine">
      <div className="lineMarks">
        {(meeting.marks ?? []).map((mark) => {
          const label = `${markLabel(mark.kind)}, ${formatClock(mark.at)}`;
          return (
            <button key={mark.id} type="button" className="lineMark" style={{ left: `clamp(14px, ${share(mark.at)}, calc(100% - 14px))` }} onClick={() => onSeek(mark.at)} aria-label={label} title={label}>
              <MarkIcon kind={mark.kind} />
            </button>
          );
        })}
      </div>
      <div
        ref={track}
        className="lineTrack"
        role="slider"
        tabIndex={0}
        aria-label={t("Garis rapat", "Meeting line")}
        aria-valuemin={0}
        aria-valuemax={length}
        aria-valuenow={Math.round(now)}
        aria-valuetext={t(`${formatClock(now)} dari ${formatDuration(length)}`, `${formatClock(now)} of ${formatDuration(length)}`)}
        onKeyDown={onKeyDown}
        onPointerMove={(event) => event.pointerType === "mouse" && setHover(timeAt(event))}
        onPointerLeave={() => setHover(null)}
        onClick={(event) => onSeek(timeAt(event))}
      >
        <Bars className="lineBars" slices={slices} />
        {position >= 0 ? (
          <>
            <div className="linePlayed" style={{ clipPath: `inset(0 calc(100% - ${share(position)}) 0 0)` }}>
              <Bars className="lineBars" slices={slices} />
            </div>
            <span className="lineHead" style={{ left: share(position) }} />
          </>
        ) : null}
        {hover !== null ? (
          <span className="lineHover" style={{ left: share(hover) }}>
            <span>{formatClock(hover)}</span>
          </span>
        ) : null}
      </div>
      <div className="lineScale" aria-hidden="true">
        {scale.map((at) => (
          <span key={at} style={{ left: share(at) }}>
            {formatClock(at)}
          </span>
        ))}
      </div>
    </div>
  );
}
