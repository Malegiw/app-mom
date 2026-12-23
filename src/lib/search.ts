import { titleOf } from "./i18n";
import type { Meeting, Segment } from "./types";

/** Lower case without accents, so "Andre" finds "André". */
export const fold = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/** The words of a query. Each of them has to be found, in any order. */
const termsOf = (query: string): string[] => [...new Set(fold(query).split(/\s+/).filter(Boolean))];
const hasAll = (text: string, terms: string[]): boolean => {
  const folded = fold(text);
  return terms.every((term) => folded.includes(term));
};

/** Splits `text` around every match, for highlighting. Odd entries are the matches. */
export function splitMatches(text: string, query: string): string[] {
  const terms = termsOf(query).sort((a, b) => b.length - a.length);
  const folded = fold(text);
  // Folding can change the length of rare characters. Then nothing is highlighted rather than the wrong letters.
  if (terms.length === 0 || folded.length !== text.length) return [text];
  const pattern = new RegExp(terms.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g");
  const parts: string[] = [];
  let from = 0;
  for (const match of folded.matchAll(pattern)) {
    parts.push(text.slice(from, match.index), text.slice(match.index, match.index + match[0].length));
    from = match.index + match[0].length;
  }
  parts.push(text.slice(from));
  return parts;
}

export type MeetingStage = "minutes" | "transcript" | "draft";

export function stageOf(meeting: Meeting): MeetingStage {
  if (meeting.minutes) return "minutes";
  return meeting.segments.length > 0 ? "transcript" : "draft";
}

export interface MeetingHit {
  meeting: Meeting;
  /** The sentence that matched, when the match was not in the title. */
  snippet?: { text: string; at: number | null; from: "transcript" | "minutes" };
}

function excerpt(text: string, terms: string[]): string {
  const folded = fold(text);
  const places = terms.map((term) => folded.indexOf(term)).filter((at) => at !== -1);
  if (places.length === 0) return "";
  const at = Math.min(...places);
  const from = Math.max(0, at - 48);
  const to = Math.min(text.length, at + 96);
  return `${from > 0 ? "…" : ""}${text.slice(from, to).trim()}${to < text.length ? "…" : ""}`;
}

function minutesTexts(meeting: Meeting): { text: string; at: number | null }[] {
  const minutes = meeting.minutes;
  if (!minutes) return [];
  return [
    { text: minutes.topic, at: null },
    { text: minutes.opening, at: null },
    ...minutes.objectives.map((text) => ({ text, at: null })),
    ...minutes.discussion.flatMap((item) => [
      { text: item.heading, at: item.at ?? null },
      { text: item.summary, at: item.at ?? null },
      ...item.points.map((text, index) => ({ text, at: item.pointTimes?.[index] ?? null })),
    ]),
    ...minutes.decisions.map((text, index) => ({ text, at: minutes.decisionTimes?.[index] ?? null })),
    ...minutes.actionItems.map((item) => ({ text: [item.task, item.owner].filter(Boolean).join(", "), at: item.at ?? null })),
    ...(minutes.openQuestions ?? []).map((item) => ({ text: item.text, at: item.at ?? null })),
    { text: minutes.summary, at: null },
  ];
}

/** Looks through titles, people, minutes, and every word of the transcripts. */
export function searchMeetings(meetings: Meeting[], query: string, stage: MeetingStage | "all" = "all"): MeetingHit[] {
  const terms = termsOf(query);
  const hits: MeetingHit[] = [];
  for (const meeting of meetings) {
    if (stage !== "all" && stageOf(meeting) !== stage) continue;
    if (terms.length === 0 || hasAll([titleOf(meeting), meeting.location, meeting.organizer, ...meeting.attendees.map((person) => person.name)].join("\n"), terms)) {
      hits.push({ meeting });
      continue;
    }
    const inMinutes = minutesTexts(meeting).find((item) => hasAll(item.text, terms));
    if (inMinutes) {
      hits.push({ meeting, snippet: { text: excerpt(inMinutes.text, terms), at: inMinutes.at, from: "minutes" } });
      continue;
    }
    const spoken = meeting.segments.find((segment) => hasAll(`${segment.speaker} ${segment.text}`, terms));
    if (spoken) hits.push({ meeting, snippet: { text: excerpt(spoken.text, terms) || spoken.text.slice(0, 120), at: spoken.start, from: "transcript" } });
  }
  return hits;
}

export interface TranscriptFilter {
  query: string;
  /** Empty for everyone. */
  speaker: string | null;
  /** Only passages in which a moment was marked. */
  marked: boolean;
}

export function filterSegments(segments: Segment[], filter: TranscriptFilter, markedIds: Set<string>): Segment[] {
  const terms = termsOf(filter.query);
  return segments.filter(
    (segment) =>
      (filter.speaker === null || segment.speaker.trim() === filter.speaker) &&
      (!filter.marked || markedIds.has(segment.id)) &&
      hasAll(`${segment.speaker} ${segment.text}`, terms),
  );
}

export interface OpenAction {
  meeting: Meeting;
  index: number;
}

/** Follow-ups from every meeting that nobody has ticked off yet, newest meeting first. */
export function openActions(meetings: Meeting[]): OpenAction[] {
  return [...meetings]
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
    .flatMap((meeting) => (meeting.minutes?.actionItems ?? []).flatMap((item, index) => (item.done ? [] : [{ meeting, index }])));
}
