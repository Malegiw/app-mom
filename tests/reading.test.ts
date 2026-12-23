import { describe, expect, it } from "vitest";
import { minutesToText } from "../src/lib/export/text";
import { fromLines, keepTimes, toLines } from "../src/lib/minutesEdit";
import { carryDone, mergeAttendees } from "../src/lib/minutesJobs";
import { buildSampleMeeting } from "../src/lib/sample";
import { filterSegments, openActions, searchMeetings, splitMatches } from "../src/lib/search";
import { meetingLength, segmentAt, wordsPerSlice } from "../src/lib/timeline";
import type { Segment } from "../src/lib/types";

const sample = () => buildSampleMeeting(new Date(2026, 11, 24));
const say = (start: number | null, text: string, speaker = ""): Segment => ({ id: `${start}-${text}`, start, speaker, text });

describe("finding things again", () => {
  it("finds a word in the title, the minutes, and the transcript, and says where", () => {
    const meeting = sample();
    expect(searchMeetings([meeting], "peluncuran aplikasi")[0].snippet).toBeUndefined();
    expect(searchMeetings([meeting], "materi promosi")[0].snippet).toMatchObject({ from: "minutes", at: 238 });
    expect(searchMeetings([meeting], "cukup mewakili")[0].snippet).toMatchObject({ from: "transcript", at: 149 });
    expect(searchMeetings([meeting], "gajah")).toEqual([]);
  });

  it("takes the words of a query in any order, without accents or capitals", () => {
    const segments = [say(0, "Pemasok besi dihubungi hari ini", "André"), say(9, "Anggaran disetujui", "Budi")];
    const find = (query: string) => filterSegments(segments, { query, speaker: null, marked: false }, new Set()).map((segment) => segment.start);
    expect(find("BESI pemasok")).toEqual([0]);
    expect(find("andre besi")).toEqual([0]);
    expect(find("besi anggaran")).toEqual([]);
    expect(find("  ")).toEqual([0, 9]);
  });

  it("combines the speaker and marked filters", () => {
    const segments = [say(0, "satu", "Rina"), say(5, "dua", "Rina"), say(9, "tiga", "Budi")];
    expect(filterSegments(segments, { query: "", speaker: "Rina", marked: true }, new Set([segments[1].id, segments[2].id]))).toEqual([segments[1]]);
  });

  it("highlights every word of the query and nothing else", () => {
    expect(splitMatches("Besi dari pemasok besi", "besi pemasok")).toEqual(["", "Besi", " dari ", "pemasok", " ", "besi", ""]);
    expect(splitMatches("Biaya 5.000 (perlu dicek)", "(perlu")).toEqual(["Biaya 5.000 ", "(perlu", " dicek)"]);
    expect(splitMatches("Apa saja", "")).toEqual(["Apa saja"]);
  });

  it("lists follow-ups nobody has ticked off, newest meeting first", () => {
    const old = { ...sample(), date: "2026-11-02" };
    const recent = sample();
    recent.minutes!.actionItems[0].done = true;
    const open = openActions([old, recent]);
    expect(open).toHaveLength(11);
    expect(open[0]).toMatchObject({ meeting: recent, index: 1 });
  });
});

describe("the meeting line", () => {
  it("draws silence as nothing and speech where it was spoken", () => {
    const line = wordsPerSlice([say(0, "satu dua tiga empat"), say(50, "lima enam tujuh delapan")], 100, 10);
    expect(line[0]).toBeGreaterThan(0);
    expect(line[5]).toBeGreaterThan(0);
    expect(line.slice(1, 5)).toEqual([0, 0, 0, 0]);
    expect(line.slice(6)).toEqual([0, 0, 0, 0]);
  });

  it("survives empty meetings and words at the very end", () => {
    expect(wordsPerSlice([], 0, 4)).toEqual([0, 0, 0, 0]);
    expect(wordsPerSlice([say(10, "akhir")], 10, 4).every(Number.isFinite)).toBe(true);
    expect(wordsPerSlice([say(null, "tanpa waktu")], 10, 2)).toEqual([0, 0]);
  });

  it("is as long as the last thing that happened", () => {
    expect(meetingLength({ durationSec: 30, segments: [say(60, "satu dua tiga empat lima")], marks: [] })).toBe(62);
    expect(meetingLength({ durationSec: 30, segments: [], marks: [{ id: "a", at: 45, kind: "important" }] })).toBe(45);
  });

  it("knows which passage is being spoken", () => {
    const segments = [say(0, "a"), say(10, "b"), say(null, "c"), say(20, "d")];
    expect(segmentAt(segments, 9.9)?.text).toBe("b");
    expect(segmentAt(segments, 15)?.text).toBe("b");
    expect(segmentAt([say(5, "a")], 1)).toBeNull();
  });
});

describe("editing minutes by hand", () => {
  it("keeps the time of every sentence that is still there", () => {
    expect(keepTimes(["a", "b", "c"], [1, 2, 3], ["c", "a"])).toEqual([3, 1]);
    expect(keepTimes(["a", "b"], [1, 2], ["a", "b yang diperbaiki"])).toEqual([1, 2]);
    expect(keepTimes(["a"], [1], ["a", "baru"])).toEqual([1, null]);
    expect(keepTimes(["a"], undefined, ["a"])).toEqual([null]);
  });

  it("reads one item per line and drops pasted bullets", () => {
    expect(fromLines("- satu\n\n2. dua\n  3 kapal tiba  ")).toEqual(["satu", "dua", "3 kapal tiba"]);
    expect(fromLines(toLines(["a", "b"]))).toEqual(["a", "b"]);
  });

  it("keeps finished follow-ups finished when the minutes are written again", () => {
    const before = sample().minutes!;
    before.actionItems[2].done = true;
    const after = carryDone(sample().minutes!, before);
    expect(after.actionItems.map((item) => Boolean(item.done))).toEqual([false, false, true, false, false, false]);
  });

  it("does not list a person twice", () => {
    const merged = mergeAttendees(sample().attendees, [{ name: "rina wulandari", role: "" }, { name: "Tono", role: "Tamu" }]);
    expect(merged.map((person) => person.name)).toEqual(["Rina Wulandari", "Bagus Pratama", "Sari Dewi", "Andi Nugroho", "Dimas Saputra", "Tono"]);
  });
});

describe("minutes as plain text", () => {
  it("follows the language of the minutes and leaves out who was absent", () => {
    const text = minutesToText(sample(), "id");
    expect(text).toContain("Tindak lanjut\n- Menyelesaikan fitur notifikasi (Bagus Pratama, Rabu depan)");
    expect(text).toContain("Hadir\nRina Wulandari, Bagus Pratama, Sari Dewi, Andi Nugroho\n");
    expect(text).not.toContain("Dimas");
    expect(minutesToText(sample(), "en")).toContain("Decisions\n1. ");
  });

  it("translates the name Notula gave a meeting, never a name from a person", () => {
    expect(minutesToText({ ...sample(), title: "Rapat tanpa judul" }, "en")).toMatch(/^Untitled meeting\n/);
    expect(minutesToText({ ...sample(), title: "Untitled meeting" }, "id")).toMatch(/^Rapat tanpa judul\n/);
    expect(minutesToText({ ...sample(), title: "Rapat gudang" }, "en")).toMatch(/^Rapat gudang\n/);
  });
});
