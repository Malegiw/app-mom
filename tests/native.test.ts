import { describe, expect, it } from "vitest";
import { LiveChunker } from "../src/lib/liveAudio";
import { bytesFromBase64, floatsFromPcm, parseMeta } from "../src/lib/native";

describe("recordings made by the iPhone and iPad app", () => {
  it("reads 16-bit samples back as floats", () => {
    const pcm = new Int16Array([0, 16384, -32768]);
    const base64 = btoa(String.fromCharCode(...new Uint8Array(pcm.buffer)));
    expect([...floatsFromPcm(bytesFromBase64(base64))]).toEqual([0, 0.5, -1]);
  });

  it("refuses notes it cannot place in a meeting", () => {
    expect(parseMeta("")).toBeNull();
    expect(parseMeta('{"meetingId":"a"}')).toBeNull();
    expect(parseMeta('{"meetingId":"a","sessionId":"b","base":12}')).toMatchObject({ meetingId: "a", sessionId: "b", base: 12, language: "id" });
  });

  it("continues a running recording at the right time", () => {
    const starts: number[] = [];
    const chunker = new LiveChunker(16_000, (chunk) => starts.push(chunk.startSec), { startSeconds: 120, minSeconds: 1, maxSeconds: 2 });
    for (let i = 0; i < 40; i += 1) chunker.push(new Float32Array(1_600).fill(0.5));
    expect(starts).toEqual([120, 122]);
  });
});
