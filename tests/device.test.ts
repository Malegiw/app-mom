import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askClaudeApp, checkAnswer, forgetRequest, keyIn, pendingRequest, TEST_ID } from "../src/lib/claudeApp";
import { deviceTranscribe, kindOf, linesFromWords, type TimedWord } from "../src/lib/device";
import { buildHandoffPrompt, parseHandoffReply } from "../src/lib/handoff";
import { pickProvider, writesByItself } from "../src/lib/minutesJobs";
import { buildSampleMeeting } from "../src/lib/sample";
import { chooseWorker, namesIn } from "../src/lib/transcribe";

type Reply = (message: Record<string, unknown>) => unknown;

/** Stands in for the iPhone and iPad app: answers the page's commands. */
function installApp(reply: Reply) {
  const sent: Record<string, unknown>[] = [];
  const stored = new Map<string, string>();
  vi.stubGlobal("window", {
    webkit: { messageHandlers: { notula: { postMessage: async (message: Record<string, unknown>) => (sent.push(message), reply(message)) } } },
  });
  vi.stubGlobal("document", { visibilityState: "visible", addEventListener: () => undefined, removeEventListener: () => undefined });
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  });
  return sent;
}

afterEach(() => vi.unstubAllGlobals());

describe("speech to text on the device", () => {
  it("makes one timed line per sentence", () => {
    const words: TimedWord[] = [
      [0, 0.6, "Good"],
      [0.6, 1.3, " morning"],
      [1.3, 1.8, " everyone."],
      [2, 2.4, " We"],
      [2.4, 3, " start"],
    ];
    expect(linesFromWords(words)).toEqual([
      { start: 0, end: 1.8, text: "Good morning everyone." },
      { start: 2, end: 3, text: "We start" },
    ]);
  });

  it("starts a new line after a silence", () => {
    expect(linesFromWords([[0, 1, "Baik"], [5, 6, " lanjut"]]).map((line) => [line.start, line.text])).toEqual([
      [0, "Baik"],
      [5, "lanjut"],
    ]);
  });

  it("puts punctuation that arrives late at the end of the line before it", () => {
    const lines = linesFromWords([[0, 1, "before"], [1, 2, " Friday"], [27.4, 27.4, "."], [31.9, 32.1, " The"], [32.1, 32.4, " budget"]]);
    expect(lines).toEqual([
      { start: 0, end: 2, text: "before Friday." },
      { start: 31.9, end: 32.4, text: "The budget" },
    ]);
  });

  it("breaks up speech without any punctuation", () => {
    const words = Array.from({ length: 60 }, (_, i): TimedWord => [i, i + 1, ` kata${i}`]);
    const lines = linesFromWords(words);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.every((line) => line.end - line.start <= 25)).toBe(true);
    expect(lines.map((line) => line.text).join(" ").split(" ")).toHaveLength(60);
  });

  it("knows which files Apple can open", () => {
    expect(kindOf("audio/mp4")).toBe("m4a");
    expect(kindOf("video/mp4")).toBe("mp4");
    expect(kindOf("audio/wav")).toBe("wav");
    expect(kindOf("audio/mpeg")).toBe("mp3");
    expect(kindOf("video/quicktime")).toBe("mov");
    expect(kindOf("", "Rapat Senin.MP3")).toBe("mp3");
    expect(kindOf("audio/webm;codecs=opus")).toBeNull();
    expect(kindOf("", "rapat.mkv")).toBeNull();
  });

  it("hands over a file in whole pieces and returns timed lines", async () => {
    const pieces: number[] = [];
    let asked = 0;
    const sent = installApp((message) => {
      if (message.command === "speechOpen") return "job";
      if (message.command === "speechAppend") return pieces.push(atob(message.data as string).length);
      if (message.command === "speechStatus") return (asked += 1) < 2 ? { done: false, percent: 40 } : { done: true, percent: 100, seconds: 3, words: [[0, 1, "Halo."]] };
      return true;
    });
    const result = await deviceTranscribe(new Blob([new Uint8Array(1_000_000)], { type: "audio/mp4" }), { language: "id", names: ["Rina"] });
    expect(pieces).toEqual([786_432, 213_568]);
    expect(sent.find((message) => message.command === "speechRun")).toMatchObject({ id: "job", language: "id", names: ["Rina"] });
    expect(result).toEqual({ segments: [{ start: 0, end: 1, text: "Halo." }], durationSec: 3 });
  });

  it("tells the app to stop when the person cancels", async () => {
    const sent = installApp((message) => (message.command === "speechOpen" ? "job" : { done: false, percent: 0 }));
    const abort = new AbortController();
    const work = deviceTranscribe(new Blob([new Uint8Array(10)], { type: "audio/mp4" }), { language: "id", signal: abort.signal });
    abort.abort();
    await expect(work).rejects.toThrow();
    expect(sent.at(-1)).toMatchObject({ command: "speechCancel", id: "job" });
  });

  it("passes on the names from the meeting once each", () => {
    const names = namesIn(buildSampleMeeting(new Date(2026, 10, 14)));
    expect(names.length).toBeGreaterThan(1);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe("who does the work", () => {
  const on = { state: "ready", whisper: true } as const;
  const off = { state: "offline", whisper: false } as const;
  const ready = { state: "ready" } as const;
  const missing = { state: "missing" } as const;

  it("prefers the computer, and falls back to this device", () => {
    expect(chooseWorker("auto", on, ready)).toBe("engine");
    expect(chooseWorker("auto", off, ready)).toBe("device");
    expect(chooseWorker("auto", off, missing)).toBeNull();
  });

  it("follows an explicit choice", () => {
    expect(chooseWorker("device", on, ready)).toBe("device");
    expect(chooseWorker("device", on, missing)).toBeNull();
    expect(chooseWorker("engine", off, ready)).toBeNull();
  });

  const signedIn = { state: "ready", claude: { installed: true, loggedIn: true, plan: "pro" } } as const;
  const away = { state: "offline", claude: { installed: false, loggedIn: false, plan: "" } } as const;

  it("uses the Claude app only inside the iPhone and iPad app, once it is connected", () => {
    const settings = { anthropicKey: "", workMode: "device", claudeShortcut: true } as const;
    expect(pickProvider(signedIn, settings)).toBe("engine");
    installApp(() => true);
    expect(pickProvider(signedIn, settings)).toBe("app");
    expect(pickProvider(away, { ...settings, workMode: "auto" })).toBe("app");
    expect(pickProvider(signedIn, { ...settings, workMode: "auto" })).toBe("engine");
    expect(pickProvider(away, { ...settings, claudeShortcut: false })).toBeNull();
    expect(pickProvider(away, { ...settings, workMode: "engine" })).toBeNull();
  });

  it("never starts paid API work by itself", () => {
    expect([writesByItself("engine"), writesByItself("app"), writesByItself("api"), writesByItself(null)]).toEqual([true, true, false, false]);
  });
});

describe("minutes through the Claude app", () => {
  let outcome: Record<string, unknown>;
  let sent: Record<string, unknown>[];
  const never = new AbortController().signal;
  const request = { id: "rapat-1", language: "id", detail: "standard" } as const;

  beforeEach(() => {
    outcome = { id: "", waiting: false };
    sent = installApp((message) => {
      if (message.command === "claudeAsk") outcome = { id: message.id, waiting: true };
      if (message.command === "claudeStatus") return outcome;
      if (message.command === "claudeDrop") outcome = { id: outcome.id, waiting: true };
      return true;
    });
  });

  it("leaves drawings out of the request, because the answer would get too long", () => {
    const prompt = buildHandoffPrompt(buildSampleMeeting(new Date(2026, 10, 14)), "id", "standard", false);
    expect(prompt).not.toContain('"visuals"');
    expect(prompt).not.toContain("<rect");
    expect(prompt).toContain('"actionItems"');
  });

  it("waits, then returns the answer to the meeting that asked", async () => {
    await askClaudeApp("Transkrip", request, never);
    const key = pendingRequest()!.key;
    expect(sent.at(-1)).toMatchObject({ command: "claudeAsk", id: key });
    expect(sent.at(-1)!.prompt).toContain(key);
    expect(await checkAnswer()).toBeNull();
    outcome = { id: key, answer: `{"request":"${key}","summary":"Selesai"}` };
    const result = await checkAnswer();
    expect(result?.request.id).toBe("rapat-1");
    expect(parseHandoffReply(result!.answer!).summary).toBe("Selesai");
  });

  it("does not put a late answer into another meeting", async () => {
    await askClaudeApp("Transkrip A", request, never);
    const first = pendingRequest()!.key;
    await forgetRequest();
    await askClaudeApp("Transkrip B", { ...request, id: "rapat-2" }, never);
    const second = pendingRequest()!.key;
    // The shortcut of the first request finishes while the second is waiting.
    outcome = { id: second, answer: `{"request": "${first}", "summary": "A"}` };
    expect(await checkAnswer()).toBeNull();
    expect(sent.at(-1)).toMatchObject({ command: "claudeDrop" });
    outcome = { id: second, answer: `{"request": "${second}", "summary": "B"}` };
    expect((await checkAnswer())?.request.id).toBe("rapat-2");
  });

  it("accepts an answer without the key, and a plain word in the connection test", async () => {
    await askClaudeApp("Transkrip", request, never);
    outcome = { id: pendingRequest()!.key, answer: '{"summary":"x"}' };
    expect((await checkAnswer())?.answer).toBe('{"summary":"x"}');
    await askClaudeApp("Uji", { ...request, id: TEST_ID }, never);
    expect(sent.at(-1)!.prompt).toBe("Uji");
    outcome = { id: pendingRequest()!.key, answer: "siap" };
    expect((await checkAnswer())?.answer).toBe("siap");
    expect(keyIn("siap")).toBeNull();
  });

  it("reports a shortcut that failed", async () => {
    await askClaudeApp("Transkrip", request, never);
    outcome = { id: pendingRequest()!.key, error: "Pintasan Notula gagal dijalankan." };
    expect((await checkAnswer())?.error).toContain("gagal");
  });

  it("does not wait for the screen after a cancel", async () => {
    vi.stubGlobal("document", { visibilityState: "hidden", addEventListener: () => undefined, removeEventListener: () => undefined });
    const abort = new AbortController();
    const asking = askClaudeApp("Transkrip", request, abort.signal);
    abort.abort();
    await expect(asking).rejects.toThrow();
    expect(pendingRequest()).toBeNull();
  });

  it("forgets the request when Shortcuts cannot be opened", async () => {
    installApp((message) => message.command !== "claudeAsk");
    await expect(askClaudeApp("Transkrip", request, never)).rejects.toThrow();
    expect(pendingRequest()).toBeNull();
  });
});
