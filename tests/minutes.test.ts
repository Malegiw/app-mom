import { describe, expect, it } from "vitest";
import { formatClock, formatDate, formatDuration, parseClock } from "../src/lib/format";
import { citeTime, meetingBrief, MinutesSchema, outputJsonSchema, systemPrompt, toMinutes } from "../src/lib/minutesPrompt";
import { buildSampleMeeting } from "../src/lib/sample";
import type { Segment } from "../src/lib/types";

const at = (start: number | null, text = "x"): Segment => ({ id: String(start), start, speaker: "", text });

describe("clock times", () => {
  it("reads back what it writes", () => {
    for (const seconds of [0, 4, 75, 599, 3599, 3600, 3725, 36_000]) expect(parseClock(formatClock(seconds))).toBe(seconds);
    expect(parseClock("[1:02:05]")).toBe(3725);
    expect(parseClock("tidak ada")).toBeNull();
  });

  it("writes dates and lengths in both languages", () => {
    expect(formatDate("2026-11-14", true, "id")).toBe("Sabtu, 14 November 2026");
    expect(formatDate("2026-08-05", true, "en")).toBe("Wednesday, 5 August 2026");
    expect(formatDuration(3725, "id")).toBe("1 jam 2 menit");
    expect(formatDuration(3725, "en")).toBe("1 hr 2 min");
  });
});

describe("citeTime", () => {
  const segments = [at(4), at(31), at(null), at(96), at(200)];
  it("lands on the passage that holds the cited moment", () => {
    expect(citeTime("00:31", segments)).toBe(31);
    expect(citeTime("[00:45]", segments)).toBe(31);
    expect(citeTime("3:25", segments)).toBe(200);
  });
  it("drops a time the transcript does not have", () => {
    expect(citeTime("", segments)).toBeNull();
    expect(citeTime("59:00", segments)).toBeNull();
    expect(citeTime("00:01", segments)).toBeNull();
    expect(citeTime("00:31", [at(null)])).toBeNull();
  });
});

describe("minutes with times", () => {
  const meeting = buildSampleMeeting(new Date(2026, 10, 14));
  const answer = {
    title: "T",
    topic: "Topik",
    opening: "",
    objectives: [],
    discussion: [{ heading: "Jadwal", at: "03:12", summary: "Satu.", points: [{ text: "Mundur", at: "03:41" }, { text: " ", at: "" }, "Tanpa waktu"] }],
    decisions: [{ text: "Tanggal 8", at: "04:19" }, { text: "Waktu ngawur", at: "88:00" }],
    actionItems: [{ task: "Kirim", owner: "Rina", due: "", at: null }],
    openQuestions: [{ text: "Perlu putaran kedua?", at: "02:36" }],
    summary: "",
    attendees: [],
    imageCaptions: [],
  };

  it("keeps each time next to its sentence and checks it against the transcript", () => {
    const minutes = toMinutes(MinutesSchema.parse(answer), "claude", { segments: meeting.segments, language: "en", detail: "full" });
    expect(minutes.discussion[0]).toMatchObject({ at: 192, points: ["Mundur", "Tanpa waktu"], pointTimes: [221, null] });
    expect(minutes.decisions).toEqual(["Tanggal 8", "Waktu ngawur"]);
    expect(minutes.decisionTimes).toEqual([259, null]);
    expect(minutes.actionItems[0]).toEqual({ task: "Kirim", owner: "Rina", due: "" });
    expect(minutes.openQuestions).toEqual([{ text: "Perlu putaran kedua?", at: 156 }]);
    expect(minutes).toMatchObject({ language: "en", detail: "full" });
  });

  it("tells Claude about the flagged moments and the level of detail", () => {
    const brief = meetingBrief(meeting, 0);
    expect(brief).toContain("<flagged_moments>");
    expect(brief).toContain("[04:22] marked as a decision");
    expect(meetingBrief({ ...meeting, marks: undefined }, 0)).not.toContain("flagged_moments");
    expect(systemPrompt("id", false, "full")).toContain("How thorough: complete");
    expect(systemPrompt("id", false, "brief")).toContain("How thorough: brief");
    expect(systemPrompt("en")).toContain("(to be checked)");
    expect((outputJsonSchema(false) as { required: string[] }).required).toContain("openQuestions");
  });
});
