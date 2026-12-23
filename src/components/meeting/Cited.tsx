import { createContext, useContext, useId, useState, type ReactNode } from "react";
import { Play, ScrollText } from "lucide-react";
import { Button } from "@/components/arc/button/button";
import { formatClock } from "@/lib/format";
import { t } from "@/lib/i18n";
import type { MeetingPlayer } from "@/lib/player";
import { segmentAt } from "@/lib/timeline";
import type { Segment } from "@/lib/types";

/** What a time in the minutes needs to show its source: the transcript, the recordings, and a way there. */
export interface Source {
  segments: Segment[];
  player: MeetingPlayer | null;
  onOpen: (at: number) => void;
}
export const SourceContext = createContext<Source | null>(null);

/**
 * The time a sentence of the minutes rests on, and the very words that were said then. Two parts,
 * so a table row can put the words under the whole row instead of inside one narrow column.
 */
export function useCitation(at: number | null | undefined): { chip: ReactNode; passage: ReactNode } {
  const source = useContext(SourceContext);
  const [open, setOpen] = useState(false);
  const id = useId();
  if (at === null || at === undefined || !source) return { chip: null, passage: null };
  const first = segmentAt(source.segments, at);
  const index = first ? source.segments.indexOf(first) : -1;
  const passage = index === -1 ? [] : source.segments.slice(index, index + 2);
  const playable = source.player?.trackFor(at) != null;

  return {
    chip: (
      <>
        {" "}
        <button type="button" className="timeChip" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen((value) => !value)} aria-label={t(`Lihat ucapan pada ${formatClock(at)}`, `Show what was said at ${formatClock(at)}`)}>
          {formatClock(at)}
        </button>
      </>
    ),
    passage: open ? (
      <span id={id} className="passage" role="note">
        {passage.map((segment) => (
          <span key={segment.id}>
            {segment.speaker ? <span className="segSpeaker">{segment.speaker}: </span> : null}
            {segment.text}
          </span>
        ))}
        <span className="row">
          {playable ? (
            <Button size="sm" variant="secondary" onClick={() => source.player?.playAt(at)}>
              <Play size={16} strokeWidth={1.75} aria-hidden="true" />
              {t("Dengarkan", "Listen")}
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" onClick={() => source.onOpen(at)}>
            <ScrollText size={16} strokeWidth={1.75} aria-hidden="true" />
            {t("Buka di transkrip", "Open in the transcript")}
          </Button>
        </span>
      </span>
    ) : null,
  };
}

/** A sentence with its time. Tapping the time opens the words right underneath, so a claim can be checked on the spot. */
export function Cited({ at, children }: { at: number | null | undefined; children: ReactNode }) {
  const { chip, passage } = useCitation(at);
  return (
    <>
      {children}
      {chip}
      {passage}
    </>
  );
}
