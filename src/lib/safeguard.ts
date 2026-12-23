import Dexie, { type EntityTable } from "dexie";
import { uid } from "./types";

/**
 * A running recording in the browser lives in memory, so a crash, a dead battery, or a closed tab
 * would take it along. Its pieces are therefore also written to storage every few seconds, and
 * removed once the finished recording is saved in the meeting. This is a separate database: the
 * meetings themselves are not touched by it.
 */
export interface GuardedSession {
  id: string;
  meetingId: string;
  base: number;
  mime: string;
  language: string;
  startedAt: number;
  /** Seconds recorded when the last piece was written. */
  seconds: number;
}

interface Part {
  id: string;
  sessionId: string;
  seq: number;
  blob: Blob;
}

class PartsDB extends Dexie {
  sessions!: EntityTable<GuardedSession, "id">;
  parts!: EntityTable<Part, "id">;
  constructor() {
    super("notula-parts");
    this.version(1).stores({ sessions: "id", parts: "id, sessionId" });
  }
}

const parts = new PartsDB();
const lockName = (id: string) => `notula-recording-${id}`;
/** Without the lock API, a session that has not been written to for this long is taken to be dead. */
const STALE_MS = 90_000;

export interface Safeguard {
  add: (blob: Blob, seconds: number) => void;
  /** The recording is safely stored elsewhere: drop the pieces. */
  release: () => Promise<void>;
}

/** Starts guarding a recording. Trouble with storage never gets in the way of the recording itself. */
export function guardRecording(session: Omit<GuardedSession, "seconds">): Safeguard {
  let seq = 0;
  let unlock: () => void = () => undefined;
  // Held for as long as this page is alive, so another tab can tell a running recording from a lost one.
  void navigator.locks?.request(lockName(session.id), () => new Promise<void>((resolve) => (unlock = resolve))).catch(() => undefined);
  let writing: Promise<unknown> = parts.sessions.put({ ...session, seconds: 0 }).catch(() => undefined);
  return {
    add: (blob, seconds) => {
      const part: Part = { id: uid(), sessionId: session.id, seq: seq++, blob };
      writing = writing
        .then(() => parts.transaction("rw", parts.sessions, parts.parts, async () => {
          await parts.parts.add(part);
          await parts.sessions.update(session.id, { seconds });
        }))
        .catch(() => undefined);
    },
    release: async () => {
      await writing;
      await dropGuarded(session.id).catch(() => undefined);
      unlock();
    },
  };
}

export async function dropGuarded(id: string): Promise<void> {
  await parts.transaction("rw", parts.sessions, parts.parts, async () => {
    await parts.parts.where("sessionId").equals(id).delete();
    await parts.sessions.delete(id);
  });
}

/** Recordings that were cut off before they could be saved, with whatever sound had been written. */
export async function lostRecordings(): Promise<{ session: GuardedSession; blob: Blob }[]> {
  const sessions = await parts.sessions.toArray();
  if (sessions.length === 0) return [];
  const held = navigator.locks ? new Set(((await navigator.locks.query()).held ?? []).map((lock) => lock.name)) : null;
  const lost: { session: GuardedSession; blob: Blob }[] = [];
  for (const session of sessions) {
    const alive = held ? held.has(lockName(session.id)) : Date.now() - (session.startedAt + session.seconds * 1000) < STALE_MS;
    if (alive) continue;
    const pieces = (await parts.parts.where("sessionId").equals(session.id).toArray()).sort((a, b) => a.seq - b.seq);
    lost.push({ session, blob: new Blob(pieces.map((piece) => piece.blob), { type: session.mime }) });
  }
  return lost;
}
