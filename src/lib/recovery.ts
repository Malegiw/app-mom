import { addAsset, db, replaceSourceSegments } from "./db";
import { nowHHMM, todayISO } from "./format";
import { dropGuarded, lostRecordings } from "./safeguard";
import { extensionForMime } from "./recorder";
import { isNative, nativeDiscard, nativeLeftovers, nativeStatus, parseMeta, recoverRecording, type RecordingMeta } from "./native";
import { namesIn, transcribe } from "./transcribe";
import { fromTimedText } from "./transcript";
import type { Asset, Meeting } from "./types";
import { t } from "./i18n";

export interface SavedRecording {
  meetingId: string;
  title: string;
}

/** The meeting a recording belongs to, made anew if it is gone, so no recording is ever left without a home. */
async function homeFor(meta: RecordingMeta | null, id: string): Promise<Meeting> {
  const existing = meta ? await db.meetings.get(meta.meetingId) : undefined;
  if (existing) return existing;
  const started = new Date(meta?.startedAt ?? Date.now());
  const meeting: Meeting = {
    id: meta?.meetingId ?? id,
    title: t("Rekaman yang dipulihkan", "Recovered recording"),
    date: todayISO(started),
    startTime: nowHHMM(started),
    endTime: "",
    platform: "offline",
    location: "",
    organizer: "",
    notetaker: "",
    attendees: [],
    segments: [],
    minutes: null,
    durationSec: 0,
    language: meta?.language === "en" ? "en" : "id",
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  await db.meetings.put(meeting);
  return meeting;
}

/** The meeting whose recording is still running in the app, if any. */
export async function runningMeeting(): Promise<string | null> {
  const status = await nativeStatus();
  if (status.state === "idle") return null;
  return (await homeFor(parseMeta(status.meta), status.id)).id;
}

/** Saves browser recordings that were cut off by a crash, a dead battery, or a closed tab. */
async function saveLost(): Promise<SavedRecording[]> {
  const saved: SavedRecording[] = [];
  for (const { session, blob } of await lostRecordings()) {
    try {
      const already = await db.assets.filter((asset) => asset.sessionId === session.id).count();
      if (already === 0 && blob.size > 0 && session.seconds >= 1) {
        const meeting = await homeFor({ meetingId: session.meetingId, sessionId: session.id, base: session.base, language: session.language, mode: "off", startedAt: session.startedAt }, session.id);
        const started = new Date(session.startedAt);
        await addAsset({
          meetingId: meeting.id,
          kind: "audio",
          name: `${t("Rekaman", "Recording")} ${todayISO(started)} ${nowHHMM(started).replace(":", ".")}.${extensionForMime(session.mime)}`,
          mime: session.mime,
          blob,
          caption: "",
          width: 0,
          height: 0,
          sessionId: session.id,
          offsetSec: session.base,
          unread: true,
        });
        await db.meetings.update(meeting.id, { durationSec: Math.max(meeting.durationSec, Math.round(session.base + session.seconds)) });
        saved.push({ meetingId: meeting.id, title: meeting.title });
      }
      await dropGuarded(session.id);
    } catch {
      // Kept in storage. The next launch tries again.
    }
  }
  return saved;
}

/** Saves recordings that were finished or lost sight of before Notula could store them. */
export async function saveLeftovers(): Promise<SavedRecording[]> {
  const saved = await saveLost().catch((): SavedRecording[] => []);
  if (!isNative()) return saved;
  for (const leftover of await nativeLeftovers()) {
    try {
      const meta = parseMeta(leftover.meta);
      if (leftover.seconds < 0.5) {
        await nativeDiscard(leftover.id);
        continue;
      }
      const sessionId = meta?.sessionId ?? leftover.id;
      const already = await db.assets.filter((asset) => asset.sessionId === sessionId).count();
      if (already === 0) {
        const blob = await recoverRecording(leftover.id);
        const meeting = await homeFor(meta, leftover.id);
        const started = new Date(meta?.startedAt ?? Date.now());
        const base = meta?.base ?? 0;
        await addAsset({
          meetingId: meeting.id,
          kind: "audio",
          name: `${t("Rekaman", "Recording")} ${todayISO(started)} ${nowHHMM(started).replace(":", ".")}.m4a`,
          mime: "audio/mp4",
          blob,
          caption: "",
          width: 0,
          height: 0,
          sessionId,
          offsetSec: base,
          unread: true,
        });
        await db.meetings.update(meeting.id, { durationSec: Math.max(meeting.durationSec, Math.round(base + leftover.seconds)) });
        saved.push({ meetingId: meeting.id, title: meeting.title });
      }
      await nativeDiscard(leftover.id);
    } catch {
      // Kept on the device. The next launch tries again.
    }
  }
  return saved;
}

/** Rescued recordings that still have to be read, also those from an earlier launch without the engine. */
export async function unreadRecordings(): Promise<Asset[]> {
  return db.assets.filter((asset) => asset.unread === true).toArray();
}

/**
 * Reads a rescued recording as a whole. The last words before it was cut off were often still on
 * their way to the transcript. Text the person already corrected is left alone.
 * Returns the meeting if its transcript changed.
 */
export async function completeTranscript(audio: Asset): Promise<Meeting | null> {
  const source = audio.sessionId ?? audio.id;
  const base = audio.offsetSec ?? 0;
  const corrected = (meeting: Meeting) => meeting.segments.some((segment) => segment.source === source && segment.edited);
  const done = async (meeting: Meeting | null) => {
    await db.assets.update(audio.id, { unread: false });
    return meeting;
  };
  const before = await db.meetings.get(audio.meetingId);
  if (!before || corrected(before)) return done(null);
  const result = await transcribe(audio.blob, { language: before.language, names: namesIn(before) });
  const segments = fromTimedText(result.segments, base);
  const now = await db.meetings.get(audio.meetingId);
  if (!now || segments.length === 0 || corrected(now)) return done(null);
  await replaceSourceSegments(now.id, source, segments, base + result.durationSec);
  return done(now);
}
