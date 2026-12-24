import { afterEach, describe, expect, it, vi } from "vitest";
import { EngineError } from "../src/lib/engine";

const calls: string[] = [];
let failure: Error | null = null;
let mode = "auto";

vi.mock("../src/lib/native", async (original) => ({ ...(await original<object>()), isNative: () => true }));
vi.mock("../src/lib/settings", async (original) => ({ ...(await original<object>()), getSettings: () => ({ workMode: mode }) }));
vi.mock("../src/lib/engine", async (original) => ({
  ...(await original<object>()),
  getEngine: () => ({ state: "ready", whisper: true }),
  engineTranscribe: async () => {
    calls.push("engine");
    if (failure) throw failure;
    return { segments: [], durationSec: 1 };
  },
}));
vi.mock("../src/lib/device", async (original) => ({
  ...(await original<object>()),
  deviceSpeech: () => ({ state: "ready", percent: 0 }),
  deviceTranscribe: async () => (calls.push("device"), { segments: [], durationSec: 2 }),
}));

const { transcribe } = await import("../src/lib/transcribe");

describe("when the computer drops out halfway", () => {
  afterEach(() => {
    calls.length = 0;
    failure = null;
    mode = "auto";
  });

  it("lets this device take over in automatic mode", async () => {
    failure = new EngineError("gone", "offline");
    expect((await transcribe(new Blob(["x"]), { language: "id" })).durationSec).toBe(2);
    expect(calls).toEqual(["engine", "device"]);
  });

  it("keeps to the computer when the person chose it", async () => {
    mode = "engine";
    failure = new EngineError("gone", "offline");
    await expect(transcribe(new Blob(["x"]), { language: "id" })).rejects.toThrow("gone");
    expect(calls).toEqual(["engine"]);
  });

  it("does not hide other problems", async () => {
    failure = new EngineError("broken file", "bad_audio");
    await expect(transcribe(new Blob(["x"]), { language: "id" })).rejects.toThrow("broken file");
    expect(calls).toEqual(["engine"]);
  });
});
