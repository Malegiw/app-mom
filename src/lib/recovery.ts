import { addAsset, db } from "./db";
import { nowHHMM, todayISO } from "./format";
import { nativeDiscard, nativeLeftovers, nativeStatus, parseMeta, recoverRecording, type RecordingMeta } from "./native";
import type { Meeting } from "./types";

/** The meeting a recording belongs to, made anew if it is gone, so no recording is ever left without a home. */
async function homeFor(meta: RecordingMeta | null, id: string): Promise<Meeting> {
  const existing = meta ? await db.meetings.get(meta.meetingId) : undefined;
  if (existing) return existing;
  const started = new Date(meta?.startedAt ?? Date.now());
  const meeting: Meeting = {
    id: meta?.meetingId ?? id,
    title: "Rekaman yang dipulihkan",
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

/** Saves recordings that the app finished or lost sight of before Notula could store them. */
export async function saveLeftovers(): Promise<{ meetingId: string; title: string }[]> {
  const saved: { meetingId: string; title: string }[] = [];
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
          name: `Rekaman ${todayISO(started)} ${nowHHMM(started).replace(":", ".")}.m4a`,
          mime: "audio/mp4",
          blob,
          caption: "",
          width: 0,
          height: 0,
          sessionId,
          offsetSec: base,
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
