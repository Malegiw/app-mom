import { isNative } from "./native";
import { uid, type MeetingVideo, type Segment } from "./types";

/**
 * YouTube videos: only the link and the transcript the person copied from the page. Notula never
 * fetches the video, its sound, or its captions, because YouTube does not allow that.
 */

const VIDEO_ID = /^[\w-]{11}$/;
const LINK = /(?:^|[^\w.-])((?:https?:\/\/)?(?:[\w-]+\.)*(?:youtube(?:-nocookie)?\.com|youtu\.be)\/[^\s<>"']+)/i;

/** The video a link points to. The link may sit inside other text, as it does when shared from the YouTube app. */
export function youtubeId(input: string): string | null {
  const found = LINK.exec(input)?.[1];
  if (!found) return null;
  let url: URL;
  try {
    url = new URL(/^https?:/i.test(found) ? found : `https://${found}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  const path = url.pathname.split("/").filter(Boolean);
  let id: string | null | undefined;
  if (host === "youtu.be") id = path[0];
  else if (/(^|\.)youtube(-nocookie)?\.com$/.test(host)) id = path[0] === "watch" ? url.searchParams.get("v") : /^(live|shorts|embed|v)$/.test(path[0] ?? "") ? path[1] : null;
  return id && VIDEO_ID.test(id) ? id : null;
}

export function youtubeUrl(id: string, at = 0): string {
  return `https://www.youtube.com/watch?v=${id}${at >= 1 ? `&t=${Math.floor(at)}s` : ""}`;
}

/** Short enough to read, and it still opens the video. */
export const youtubeLabel = (id: string) => `youtu.be/${id}`;

/**
 * Opens the page a transcript can be copied from. On iPhone and iPad a normal link opens the YouTube
 * app, where text cannot be selected, so the Notula app asks for Safari by name. YouTube's page for
 * phones has no transcript at all, so the link asks for the full page.
 */
export function openForTranscript(id: string): void {
  const url = `${youtubeUrl(id)}&app=desktop`;
  window.open(isNative() ? `x-safari-${url}` : url, "_blank", "noopener");
}

/** Where a passage was spoken in its video, or null when it did not come from one. */
export function watchUrl(segment: Pick<Segment, "source" | "start">, videos: MeetingVideo[] | undefined): string | null {
  if (segment.start === null || !segment.source) return null;
  const video = videos?.find((item) => item.source === segment.source);
  return video ? youtubeUrl(video.id, Math.max(0, segment.start - video.offsetSec)) : null;
}

/** "0:07" and "1:02:03". On an Indonesian YouTube page the same times read "0.07" and "1.02.03". */
const TIME = String.raw`(?:(\d{1,2})[:.])?(\d{1,2})[:.](\d{2})`;
/**
 * The same time in words. The page hides it for screen readers, yet it is copied along, glued to the
 * time and to the first word: "0:077 secondsso today". One is always singular, so "1 secondso" keeps its "so".
 */
const EN = String.raw`(?:1 (?:hour|minute|second)|(?:0|[2-9]|\d{2,3}) (?:hours|minutes|seconds))`;
const ID = String.raw`\d{1,3} (?:jam|menit|detik)`;
const SPOKEN = String.raw`(?:${EN}(?:, ${EN})*|${ID}(?:, ${ID})*)`;
const LABELLED = new RegExp(String.raw`^${TIME}\s*${SPOKEN}`);
const ONLY_TIME = new RegExp(`^${TIME}$`);
const GLUED_TIME = new RegExp(`^${TIME}`);
const LABEL = new RegExp(`^${SPOKEN}`);
/** Without labels a dotted number may be a quantity, so dots only count when no time on the page has a colon. */
const COLON_TIME = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?!\d)/;
const DOTTED_TIME = /^(?:(\d{1,2})\.)?(\d{1,2})\.(\d{2})(?!\d)/;
const CHAPTER = /^(?:chapter|segmen|bab)\s+\d+\s*:\s*\S/i;

const secondsOf = (match: RegExpExecArray) => Number(match[1] ?? 0) * 3600 + Number(match[2]) * 60 + Number(match[3]);

const linesOf = (input: string) =>
  input
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);

/** A time with its label, which sits on the same line or on the next one. */
const labelledAt = (lines: string[], index: number) => LABELLED.test(lines[index]) || (ONLY_TIME.test(lines[index]) && LABEL.test(lines[index + 1] ?? ""));

const hasLabels = (lines: string[]): boolean => {
  const timed = lines.filter((line) => GLUED_TIME.test(line)).length;
  const labelled = lines.filter((_, index) => labelledAt(lines, index)).length;
  return labelled > 0 && labelled * 2 >= timed;
};

/** True for text copied from YouTube's transcript panel, recognised by the times it repeats in words. */
export const looksLikeYouTube = (input: string): boolean => hasLabels(linesOf(input));

export interface VideoTranscript {
  segments: Segment[];
  /** When the last words were spoken, in seconds of the video. Zero when the text holds no times. */
  until: number;
}

/** Paragraphs stay short, so every time in the margin points close to its words. */
const PARAGRAPH = 280;

/**
 * Reads what was copied from the transcript panel: every caption with its time, joined into
 * paragraphs. Chapters keep a line of their own. Whatever else was selected along with it, such as the
 * panel's title above or the comments below, is left out.
 */
export function parseVideoTranscript(input: string): VideoTranscript {
  const lines = linesOf(input);
  const withLabels = hasLabels(lines);
  const plainTime = lines.some((line) => COLON_TIME.test(line)) ? COLON_TIME : DOTTED_TIME;
  const captions: { start: number; text: string[]; chapter?: boolean }[] = [];
  const chapters: string[] = [];
  let open: { start: number; text: string[] } | null = null;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const time = withLabels ? (labelledAt(lines, index) ? GLUED_TIME.exec(line) : null) : plainTime.exec(line);
    if (time) {
      const start = secondsOf(time);
      let rest = line.slice(time[0].length).trim();
      if (withLabels) {
        // The label follows on the same line or on the next one.
        if (!rest) rest = lines[(index += 1)] ?? "";
        rest = rest.replace(LABEL, "").trim();
      }
      for (const chapter of chapters.splice(0)) captions.push({ start, text: [chapter], chapter: true });
      open = { start, text: rest ? [rest] : [] };
      captions.push(open);
    } else if (CHAPTER.test(line)) {
      chapters.push(line);
    } else if (open) {
      open.text.push(line);
    }
  }

  // Without any time the words are still worth keeping, one passage per line.
  if (captions.length === 0) return { segments: lines.filter((line) => !/^(transcript|transkrip)$/i.test(line)).map((text) => ({ id: uid(), start: null, speaker: "", text })), until: 0 };

  // After the last caption the page simply goes on, so only its first line belongs to it.
  const last = captions[captions.length - 1];
  last.text = last.text.slice(0, 1);

  const segments: Segment[] = [];
  let joinable = false;
  let until = 0;
  for (const caption of captions) {
    const text = caption.text.join(" ").trim();
    if (!text) continue;
    until = Math.max(until, caption.start);
    const previous = segments[segments.length - 1];
    if (joinable && !caption.chapter && previous.text.length + text.length < PARAGRAPH) previous.text = `${previous.text} ${text}`;
    else segments.push({ id: uid(), start: caption.start, speaker: "", text });
    joinable = !caption.chapter;
  }
  return { segments, until };
}

/**
 * Puts newly pasted passages of a video among those already there. A paste that spans everything
 * known replaces it, except for passages the person corrected. Any other paste is added in the order
 * of time, so a long transcript can be copied in parts.
 */
export function mergeVideoSegments(existing: Segment[], incoming: Segment[], source: string): Segment[] {
  const own = existing.filter((segment) => segment.source === source);
  const first = existing.findIndex((segment) => segment.source === source);
  const timesOf = (segments: Segment[]) => segments.flatMap((segment) => (segment.start === null ? [] : [segment.start]));
  const before = timesOf(own);
  const after = timesOf(incoming);
  const spans = after.length > 0 && Math.min(...after) <= Math.min(...before) && Math.max(...after) >= Math.max(...before);
  const kept = spans ? own.filter((segment) => segment.edited) : own;
  const taken = new Set(timesOf(kept));
  const added = incoming.filter((segment) => segment.start === null || !taken.has(segment.start)).map((segment) => ({ ...segment, source }));
  const merged = [...kept, ...added];
  // Passages without a time keep their place at the end. The sort is stable, so equal times stay in order.
  merged.sort((a, b) => (a.start === b.start ? 0 : (a.start ?? Infinity) - (b.start ?? Infinity)));
  const rest = existing.filter((segment) => segment.source !== source);
  rest.splice(first === -1 ? rest.length : first, 0, ...merged);
  return rest;
}
