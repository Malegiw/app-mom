import type { Meeting, Segment } from "./types";

/** Slowest speech still counted as talking. A gap longer than the words can fill is a silence. */
const SLOWEST_WORDS_PER_SECOND = 1.1;

const wordsIn = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** Length of the meeting on its own clock, in seconds. */
export function meetingLength(meeting: Pick<Meeting, "durationSec" | "segments" | "marks">): number {
  let length = meeting.durationSec;
  for (const segment of meeting.segments) if (segment.start !== null) length = Math.max(length, segment.start + wordsIn(segment.text) / 2.5);
  for (const mark of meeting.marks ?? []) length = Math.max(length, mark.at);
  return Math.ceil(length);
}

/** A pause after a sentence, measured in letters: about a third of a second. */
const SENTENCE_PAUSE = 6;

/**
 * How much was said in each slice of the meeting, 0 to 1. The meeting is drawn to scale: every word
 * lands where it was spoken, estimated from its place in the passage, and silences stay empty.
 */
export function wordsPerSlice(segments: Segment[], length: number, slices: number): number[] {
  const totals = new Array<number>(slices).fill(0);
  if (length <= 0 || slices <= 0) return totals;
  const timed = segments.filter((segment): segment is Segment & { start: number } => segment.start !== null).sort((a, b) => a.start - b.start);
  const width = length / slices;
  timed.forEach((segment, index) => {
    const words = segment.text.split(/\s+/).filter(Boolean);
    if (words.length === 0) return;
    const next = timed[index + 1]?.start ?? length;
    const from = Math.min(segment.start, length);
    const to = Math.min(length, Math.max(from + 0.5, Math.min(next, from + words.length / SLOWEST_WORDS_PER_SECOND)));
    // Long words take longer to say, and people breathe between sentences.
    const breaths = words.map((word) => 1 + (/[.!?]$/.test(word) ? SENTENCE_PAUSE : 0));
    const scale = (to - from) / words.reduce((sum, word, position) => sum + word.length + breaths[position], 0);
    let at = from;
    words.forEach((word, position) => {
      const spoken = word.length * scale;
      for (let slice = Math.floor(at / width); slice < slices && slice * width < at + spoken; slice += 1) {
        const overlap = Math.min(at + spoken, (slice + 1) * width) - Math.max(at, slice * width);
        if (overlap > 0) totals[slice] += overlap / spoken;
      }
      at += spoken + breaths[position] * scale;
    });
  });
  const peak = Math.max(...totals);
  return peak > 0 ? totals.map((value) => value / peak) : totals;
}

/** The passage being spoken at `at` seconds: the last one that has started by then. */
export function segmentAt(segments: Segment[], at: number): Segment | null {
  let found: Segment | null = null;
  for (const segment of segments) {
    if (segment.start === null || segment.start > at + 0.25) continue;
    if (!found || segment.start >= (found.start ?? 0)) found = segment;
  }
  return found;
}
