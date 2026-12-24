export type Platform = "offline" | "teams" | "zoom" | "meet" | "other";
export type Lang = "id" | "en";
/** How thorough the minutes are: one page, the usual, or everything of substance. */
export type DetailLevel = "brief" | "standard" | "full";

export interface Attendee {
  id: string;
  name: string;
  role: string;
  org: string;
  present: boolean;
}

/** One stretch of speech. `start` is seconds from the beginning of the meeting, or null when unknown. */
export interface Segment {
  id: string;
  start: number | null;
  speaker: string;
  text: string;
  /** Which recording or import produced this segment, so a later transcription of the same audio can replace it. */
  source?: string;
  /** True once the person corrected this part by hand. */
  edited?: boolean;
}

/** A YouTube video the transcript was copied from. Only its link is kept, never the video. */
export interface MeetingVideo {
  /** The eleven characters of the link that name the video. */
  id: string;
  /** Links the video to the transcript segments read from it, the same way a recording does. */
  source: string;
  /** Where the video starts on the meeting's clock, in seconds. */
  offsetSec: number;
}

export type MarkKind = "important" | "decision" | "action" | "question";

/** A moment the person flagged while recording. */
export interface Mark {
  id: string;
  /** Seconds from the beginning of the meeting. */
  at: number;
  kind: MarkKind;
  sessionId?: string;
}

export interface DiscussionItem {
  heading: string;
  summary: string;
  points: string[];
  /** Where in the meeting this subject begins, in seconds. */
  at?: number | null;
  /** The same for each entry of `points`, in the same order. */
  pointTimes?: (number | null)[];
}

export interface ActionItem {
  task: string;
  owner: string;
  due: string;
  /** Where in the meeting it was agreed, in seconds. */
  at?: number | null;
  /** Ticked off by the person. */
  done?: boolean;
}

/** Something that was raised and left unanswered. */
export interface OpenQuestion {
  text: string;
  at?: number | null;
}

/** The minutes themselves: opening topic, objectives, discussion, decisions, follow-ups, and closing summary. */
export interface Minutes {
  topic: string;
  opening: string;
  objectives: string[];
  discussion: DiscussionItem[];
  decisions: string[];
  /** Where in the meeting each decision was made, in the same order as `decisions`. */
  decisionTimes?: (number | null)[];
  actionItems: ActionItem[];
  openQuestions?: OpenQuestion[];
  summary: string;
  generatedAt: number;
  source: "ai" | "manual";
  model?: string;
  /** Language the minutes are written in. Exported files use it for their headings. */
  language?: Lang;
  detail?: DetailLevel;
}

export interface Meeting {
  id: string;
  title: string;
  /** ISO date, yyyy-mm-dd. */
  date: string;
  /** hh:mm, 24 hour. */
  startTime: string;
  endTime: string;
  platform: Platform;
  location: string;
  organizer: string;
  notetaker: string;
  attendees: Attendee[];
  segments: Segment[];
  marks?: Mark[];
  videos?: MeetingVideo[];
  minutes: Minutes | null;
  /** The version the current minutes replaced, so a rewrite can be taken back. */
  previousMinutes?: Minutes;
  durationSec: number;
  language: Lang;
  createdAt: number;
  updatedAt: number;
  isSample?: boolean;
}

export interface Asset {
  id: string;
  meetingId: string;
  kind: "image" | "audio";
  name: string;
  mime: string;
  blob: Blob;
  caption: string;
  width: number;
  height: number;
  createdAt: number;
  /** Audio only: links the recording to the transcript segments captured while it was made. */
  sessionId?: string;
  /** Audio only: where this recording starts on the meeting's clock, in seconds. */
  offsetSec?: number;
  /** Pictures only: true when Claude drew it for the minutes, false or absent for pictures the person added. */
  generated?: boolean;
  /** A rescued recording whose last words have not reached the transcript yet. */
  unread?: boolean;
}

export const uid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export function emptyMinutes(): Minutes {
  return {
    topic: "",
    opening: "",
    objectives: [],
    discussion: [],
    decisions: [],
    actionItems: [],
    summary: "",
    generatedAt: Date.now(),
    source: "manual",
  };
}
