import { afterEach, describe, expect, it, vi } from "vitest";
import { parseTranscript, parseVideoPaste } from "../src/lib/transcript";
import type { Segment } from "../src/lib/types";
import { looksLikeYouTube, mergeVideoSegments, openForTranscript, parseVideoTranscript, watchUrl, youtubeId, youtubeUrl } from "../src/lib/youtube";

const ID = "abcDEF12_-3";
const read = (input: string) => parseVideoTranscript(input).segments.map((segment) => [segment.start, segment.text]);

describe("youtubeId", () => {
  it("reads every kind of link YouTube hands out", () => {
    for (const link of [
      `https://www.youtube.com/watch?v=${ID}`,
      `https://m.youtube.com/watch?app=desktop&v=${ID}&t=42s`,
      `https://youtu.be/${ID}?si=share`,
      `youtu.be/${ID}`,
      `youtube.com/live/${ID}?feature=share`,
      `https://www.youtube.com/shorts/${ID}`,
      `https://www.youtube-nocookie.com/embed/${ID}`,
      `Rapat umum tahunan https://youtu.be/${ID}`,
    ])
      expect(youtubeId(link), link).toBe(ID);
  });

  it("refuses links that are not one video", () => {
    for (const link of ["", "rapat", "https://www.youtube.com/@saluran", "https://www.youtube.com/playlist?list=PL123", "https://youtu.be/pendek", `https://contoh.id/watch?v=${ID}`, `https://bukanyoutube.com/watch?v=${ID}`, `https://youtube.com.contoh.id/watch?v=${ID}`])
      expect(youtubeId(link), link).toBeNull();
  });
});

describe("parseVideoTranscript", () => {
  it("separates the time, its hidden label, and the first word, as Safari and Chrome copy them", () => {
    const text = `
0:000 secondsselamat pagi semuanya
0:011 secondso kita mulai dari anggaran
1:001 minutekemudian jadwal
1:051 minute, 5 secondslalu risiko
1:02:001 hour, 2 minutes3 hal terakhir
1:56:131 hour, 56 minutes, 13 secondsterima kasih
Judul videonya`;
    const { segments, until } = parseVideoTranscript(text);
    expect(segments).toHaveLength(1);
    expect(segments[0].text).toBe("selamat pagi semuanya so kita mulai dari anggaran kemudian jadwal lalu risiko 3 hal terakhir terima kasih");
    expect(segments[0].start).toBe(0);
    expect(until).toBe(6973);
  });

  it("reads the dotted times of an Indonesian page, whose labels are wrong", () => {
    const long = "kata ".repeat(50).trim();
    const text = `0.000 detik${long}\n0.070 detik${long}\n2.392 detik${long}\n1.56.130 detikpenutup`;
    expect(parseVideoTranscript(text).segments.map((segment) => segment.start)).toEqual([0, 7, 159]);
    expect(parseVideoTranscript(text).until).toBe(6973);
    expect(parseVideoTranscript(text).segments[2].text).toBe(`${long} penutup`);
  });

  it("reads times, labels, and words that sit on lines of their own", () => {
    expect(read("Transkrip\n0:07\n7 seconds\nhalo semuanya\n0:12\n12 seconds\nkita mulai")).toEqual([[7, "halo semuanya kita mulai"]]);
    expect(read("0:07\nhalo semuanya\n0:12\nkita mulai")).toEqual([[7, "halo semuanya kita mulai"]]);
  });

  it("starts a new paragraph at every chapter and keeps its title", () => {
    const text = "Chapter 1: Pembukaan\n0:000 secondshalo\nChapter 2: Anggaran\n0:3030 secondsangka pertama\n0:3535 secondsangka kedua\nSegmen 3: Tanpa isi";
    expect(read(text)).toEqual([
      [0, "Chapter 1: Pembukaan"],
      [0, "halo"],
      [30, "Chapter 2: Anggaran"],
      [30, "angka pertama angka kedua"],
    ]);
  });

  it("leaves out everything else on the page", () => {
    const text = "Rapat umum\n0:00 / 12:34\nDalam video ini\n0:022 secondsmulai\n0:099 secondsselesai\nJudul video\n1,2 juta subscriber\n5:00 momen favorit saya";
    expect(read(text)).toEqual([[2, "mulai selesai"]]);
  });

  it("leaves out an advertisement copied along with the panel", () => {
    const text = "Iklan Contoh\nBersponsor\ncontoh.example\nPelajari lebih lanjut\nChapter 1: Pembukaan\n0:000 secondsselamat pagi\n0:077 secondskita mulai\nRapat umum";
    expect(read(text)).toEqual([
      [0, "Chapter 1: Pembukaan"],
      [0, "selamat pagi kita mulai"],
    ]);
  });

  it("does not take quantities for times when the page writes times with a colon", () => {
    expect(read("0:05 biayanya\n2.50 juta rupiah\n0:09 per bulan")).toEqual([[5, "biayanya 2.50 juta rupiah per bulan"]]);
  });

  it("keeps text without times, one passage per line", () => {
    expect(read("Transkrip\nhalo\nkita mulai")).toEqual([
      [null, "halo"],
      [null, "kita mulai"],
    ]);
  });

  it("never guesses a speaker from words before a colon", () => {
    expect(parseVideoTranscript("0:000 secondsyang penting begini: hemat").segments[0]).toMatchObject({ speaker: "", text: "yang penting begini: hemat" });
  });
});

describe("pasting elsewhere", () => {
  it("recognises a copied YouTube transcript in the plain text field too", () => {
    const text = "0:000 secondshalo\n0:077 secondssemuanya";
    expect(looksLikeYouTube(text)).toBe(true);
    expect(parseTranscript(text).map((segment) => [segment.start, segment.text])).toEqual([[0, "halo semuanya"]]);
  });

  it("leaves ordinary notes alone", () => {
    const text = "[00:12] Rina: 7 seconds saja\nBagus: siap\n[00:30] Rina: lanjut";
    expect(looksLikeYouTube(text)).toBe(false);
    expect(parseTranscript(text).map((segment) => segment.speaker)).toEqual(["Rina", "Bagus", "Rina"]);
  });

  it("gives a time alone on a line to the line after it", () => {
    expect(parseTranscript("00:12\nRina: halo\nBagus: siap").map((segment) => [segment.start, segment.speaker])).toEqual([
      [12, "Rina"],
      [null, "Bagus"],
    ]);
  });

  it("accepts a caption file for a video", () => {
    const { segments, until } = parseVideoPaste("WEBVTT\n\n00:00:01.000 --> 00:00:04.000\nhalo\n\n00:01:05.000 --> 00:01:08.000\nselesai");
    expect(segments.map((segment) => segment.text)).toEqual(["halo selesai"]);
    expect(until).toBe(1);
  });
});

describe("mergeVideoSegments", () => {
  const part = (start: number | null, text: string, extra: Partial<Segment> = {}): Segment => ({ id: text, start, speaker: "", text, ...extra });
  const texts = (segments: Segment[]) => segments.map((segment) => segment.text);

  it("adds a second part after the first, in the same place in the meeting", () => {
    const existing = [part(0, "rekaman", { source: "mic" }), part(10, "awal", { source: "v" }), part(90, "catatan")];
    expect(texts(mergeVideoSegments(existing, [part(50, "lanjutan")], "v"))).toEqual(["rekaman", "awal", "lanjutan", "catatan"]);
  });

  it("replaces an earlier paste of the same stretch, but not what the person corrected", () => {
    const existing = [part(0, "lama", { source: "v" }), part(20, "dibetulkan", { source: "v", edited: true })];
    const merged = mergeVideoSegments(existing, [part(0, "baru"), part(20, "salah"), part(40, "akhir")], "v");
    expect(texts(merged)).toEqual(["baru", "dibetulkan", "akhir"]);
    expect(merged.every((segment) => segment.source === "v")).toBe(true);
  });

  it("loses nothing when a shorter part is pasted again", () => {
    const existing = [part(0, "a", { source: "v" }), part(20, "b", { source: "v" }), part(40, "c", { source: "v" })];
    expect(texts(mergeVideoSegments(existing, [part(20, "b lagi")], "v"))).toEqual(["a", "b", "c"]);
  });

  it("keeps passages without a time at the end", () => {
    expect(texts(mergeVideoSegments([], [part(null, "x"), part(5, "y"), part(null, "z")], "v"))).toEqual(["y", "x", "z"]);
  });
});

describe("watchUrl", () => {
  const videos = [{ id: ID, source: "v", offsetSec: 600 }];

  it("opens the video at the moment on its own clock", () => {
    expect(watchUrl({ source: "v", start: 675.4 }, videos)).toBe(`https://www.youtube.com/watch?v=${ID}&t=75s`);
    expect(watchUrl({ source: "v", start: 600 }, videos)).toBe(youtubeUrl(ID));
  });

  it("offers nothing for passages from elsewhere", () => {
    expect(watchUrl({ source: "mic", start: 5 }, videos)).toBeNull();
    expect(watchUrl({ source: "v", start: null }, videos)).toBeNull();
    expect(watchUrl({ start: 5 }, undefined)).toBeNull();
  });
});

describe("openForTranscript", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks for the full page, because the one for phones has no transcript", () => {
    const open = vi.fn();
    vi.stubGlobal("window", { open });
    openForTranscript(ID);
    expect(open).toHaveBeenCalledWith(`https://www.youtube.com/watch?v=${ID}&app=desktop`, "_blank", "noopener");
  });

  it("goes to Safari by name inside the app, not to the YouTube app", () => {
    const open = vi.fn();
    vi.stubGlobal("window", { open, webkit: { messageHandlers: { notula: { postMessage: vi.fn() } } } });
    openForTranscript(ID);
    expect(open).toHaveBeenCalledWith(`x-safari-https://www.youtube.com/watch?v=${ID}&app=desktop`, "_blank", "noopener");
  });
});
