import { describe, expect, it } from "vitest";
import { packBackup, readBackup } from "../src/lib/backup";
import { buildSampleMeeting } from "../src/lib/sample";
import type { Asset } from "../src/lib/types";

describe("backups", () => {
  it("bring back every meeting, recording, and picture unchanged", async () => {
    const meeting = { ...buildSampleMeeting(new Date(2026, 11, 24)), videos: [{ id: "abcDEF12_-3", source: "v", offsetSec: 60 }] };
    const bytes = new Uint8Array([1, 2, 3, 250]);
    const audio: Asset = { id: "a", meetingId: meeting.id, kind: "audio", name: "Rekaman.m4a", mime: "audio/mp4", blob: new Blob([bytes], { type: "audio/mp4" }), caption: "", width: 0, height: 0, createdAt: 5, sessionId: "s", offsetSec: 12 };
    const { manifest, blobOf } = await readBackup(await packBackup([meeting], [audio]));
    expect(manifest.meetings).toEqual([meeting]);
    const { blob: _, ...record } = audio;
    expect(manifest.assets).toEqual([record]);
    const back = await blobOf(manifest.assets[0]);
    expect(back?.type).toBe("audio/mp4");
    expect([...new Uint8Array(await back!.arrayBuffer())]).toEqual([...bytes]);
  });

  it("refuse a file that is something else", async () => {
    await expect(readBackup(new Blob(["halo"]))).rejects.toThrow("bukan cadangan Notula");
  });
});
