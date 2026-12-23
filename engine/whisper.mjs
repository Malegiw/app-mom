import { spawn } from "node:child_process";
import { createReadStream, existsSync } from "node:fs";
import { readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { childPath, findBinary, MODEL_PATH } from "./config.mjs";

/**
 * Speech to text on this machine with whisper.cpp. Nothing leaves the computer and no key is needed.
 * Audio that is not already 16 kHz mono WAV goes through ffmpeg first.
 */

export function whisperStatus() {
  const bin = findBinary("whisper-cli");
  const model = existsSync(MODEL_PATH);
  return { ready: Boolean(bin && model), installed: Boolean(bin), model, ffmpeg: Boolean(findBinary("ffmpeg")) };
}

function run(command, args, { signal, onStderr } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env: { ...process.env, PATH: childPath() }, stdio: ["ignore", "ignore", "pipe"] });
    let tail = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      tail = (tail + chunk).slice(-2000);
      onStderr?.(chunk);
    });
    const abort = () => child.kill("SIGTERM");
    signal?.addEventListener("abort", abort, { once: true });
    child.on("error", reject);
    child.on("close", (code) => {
      signal?.removeEventListener("abort", abort);
      if (signal?.aborted) reject(Object.assign(new Error("Dibatalkan."), { code: "aborted" }));
      else if (code === 0) resolve();
      else reject(new Error(`${command.split("/").pop()} berhenti dengan kode ${code}. ${tail.trim().split("\n").slice(-2).join(" ")}`));
    });
  });
}

// One job at a time: the speech model fills the GPU, and running two side by side makes both slower.
let queue = Promise.resolve();
function enqueue(job) {
  const next = queue.then(job, job);
  queue = next.catch(() => undefined);
  return next;
}

/** Sounds the model writes out in brackets, and the sign-offs it invents over silence. */
const NON_SPEECH = /^[\s\[(*♪]*(blank_audio|musik|music|suara musik|tepuk tangan|applause|tertawa|laughter|silence|hening|no speech)[\s\])*♪.]*$/i;
const BRACKET_ONLY = /^\s*[\[(][^\])]*[\])]\s*$/;
const INVENTED = /^\s*(terima kasih( telah| sudah)? (menonton|menyaksikan)|thanks? (you )?for watching|subtitles? by|sub(title)? indo|sampai jumpa di video)/i;

export function cleanSegments(segments) {
  const kept = segments
    .map((segment) => ({ ...segment, text: segment.text.replace(/\s+/g, " ").trim() }))
    .filter((segment) => segment.text && !NON_SPEECH.test(segment.text) && !BRACKET_ONLY.test(segment.text));
  // A result that is nothing but a video sign-off is the model filling a quiet stretch.
  if (kept.length > 0 && kept.every((segment) => INVENTED.test(segment.text))) return [];
  return kept;
}

const FRAME_SEC = 0.1;
const FRAME_BYTES = 16000 * FRAME_SEC * 2;

/** Loudness of a 16 kHz mono WAV, one value from 0 to 1 for every tenth of a second. */
export async function loudness(wavPath) {
  const frames = [];
  let rest = Buffer.alloc(0);
  let inSound = false;
  for await (const chunk of createReadStream(wavPath, { highWaterMark: 1 << 20 })) {
    let bytes = rest.length > 0 ? Buffer.concat([rest, chunk]) : chunk;
    if (!inSound) {
      // ffmpeg writes a note about itself before the sound. Read as samples it would be a loud click.
      const data = bytes.subarray(0, 4096).indexOf("data");
      bytes = bytes.subarray(data === -1 ? 44 : data + 8);
      inSound = true;
    }
    let at = 0;
    for (; at + FRAME_BYTES <= bytes.length; at += FRAME_BYTES) {
      let sum = 0;
      for (let i = at; i < at + FRAME_BYTES; i += 2) sum += bytes.readInt16LE(i) ** 2;
      frames.push(Math.sqrt(sum / (FRAME_BYTES / 2)) / 32768);
    }
    rest = bytes.subarray(at);
  }
  return frames;
}

/** Courtesies people really say, and the first thing the model makes up when nobody is speaking. */
const COURTESY = /^\W*(terima kasih( banyak| semuanya?)?|makasih|sampai jumpa( lagi)?|thank you( very much| so much)?|thanks|bye( bye)?|you|okay|ok)\W*$/i;
/** Below this nothing can be heard at all. */
const INAUDIBLE = 0.001;
/** The faintest a spoken courtesy may be, on its own and next to the rest of the recording. */
const FAINT = 0.004;
const FAINT_SHARE = 0.2;

/**
 * Drops text for which there is no sound. The model fills long silences with words, and a sentence
 * nobody said has no place in the minutes. Anything that might have been spoken stays.
 */
export function dropUnheard(segments, frames) {
  if (frames.length === 0) return segments;
  // As loud as the recording gets for at least three seconds: the people talking.
  const speech = [...frames].sort((a, b) => b - a)[Math.min(frames.length - 1, 30)];
  const loudFrames = (segment, level, margin) => {
    const from = Math.max(0, Math.floor((segment.start - margin) / FRAME_SEC));
    const to = Math.min(frames.length, Math.ceil((segment.end + margin) / FRAME_SEC));
    return frames.slice(from, to).filter((value) => value >= level).length;
  };
  return segments.filter((segment) => {
    // Times are not exact to the second, so ordinary text gets the benefit of the doubt.
    if (loudFrames(segment, INAUDIBLE, 1) === 0) return false;
    const invented = COURTESY.test(segment.text) || INVENTED.test(segment.text);
    return !invented || loudFrames(segment, Math.max(FAINT, speech * FAINT_SHARE), 0) >= 2;
  });
}

/**
 * Transcribes one audio or video file.
 * `prompt` carries the last words already transcribed, which keeps names and terms consistent
 * from one live chunk to the next.
 */
export function transcribeFile(inputPath, { language = "id", prompt = "", isWav16k = false, signal, onProgress } = {}) {
  return enqueue(async () => {
    const whisper = findBinary("whisper-cli");
    if (!whisper) throw Object.assign(new Error("whisper.cpp belum terpasang di komputer ini. Jalankan: brew install whisper-cpp"), { code: "whisper_missing" });
    if (!existsSync(MODEL_PATH)) throw Object.assign(new Error("Model Whisper belum diunduh."), { code: "model_missing" });

    const wavPath = isWav16k ? inputPath : `${inputPath}.16k.wav`;
    const outBase = `${inputPath}.out`;
    try {
      if (!isWav16k) {
        const ffmpeg = findBinary("ffmpeg");
        if (!ffmpeg) throw Object.assign(new Error("ffmpeg belum terpasang, jadi berkas ini tidak bisa dibaca. Jalankan: brew install ffmpeg"), { code: "ffmpeg_missing" });
        onProgress?.({ stage: "convert", percent: 0 });
        await run(ffmpeg, ["-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-i", inputPath, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wavPath], { signal });
      }

      const { size } = await stat(wavPath);
      const durationSec = Math.max(0, (size - 44) / 32000);
      if (durationSec < 0.2) return { segments: [], durationSec };

      const threads = String(Math.max(2, Math.min(8, os.cpus().length - 2)));
      const args = ["-m", MODEL_PATH, "-f", wavPath, "-l", language, "-oj", "-of", outBase, "-t", threads, "-sns", "-pp"];
      if (prompt) args.push("--prompt", prompt.slice(-400));
      onProgress?.({ stage: "transcribe", percent: 0 });
      await run(whisper, args, {
        signal,
        onStderr: (chunk) => {
          const match = /progress\s*=\s*(\d+)%/.exec(chunk);
          if (match) onProgress?.({ stage: "transcribe", percent: Number(match[1]) });
        },
      });

      const parsed = JSON.parse(await readFile(`${outBase}.json`, "utf8"));
      const heard = dropUnheard(
        (parsed.transcription ?? []).map((item) => ({
          start: (item.offsets?.from ?? 0) / 1000,
          end: (item.offsets?.to ?? 0) / 1000,
          text: String(item.text ?? ""),
        })),
        await loudness(wavPath),
      );
      const segments = cleanSegments(heard);
      return { segments, durationSec, language: parsed.result?.language ?? language };
    } finally {
      await Promise.all([`${outBase}.json`, ...(isWav16k ? [] : [wavPath])].map((file) => rm(file, { force: true })));
    }
  });
}

/**
 * The first transcription after a start is slow, because the model has to be read from disk and
 * prepared for the GPU. Running one second of silence up front moves that wait out of the meeting.
 */
export async function warmUp() {
  if (!whisperStatus().ready) return;
  const file = path.join(os.tmpdir(), `notula-warm-${process.pid}.wav`);
  const header = Buffer.alloc(44);
  const samples = 16000;
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + samples * 2, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(16000, 24);
  header.writeUInt32LE(32000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(samples * 2, 40);
  try {
    await writeFile(file, Buffer.concat([header, Buffer.alloc(samples * 2)]));
    await transcribeFile(file, { isWav16k: true });
  } catch {
    // Warming up is a courtesy. A failure here shows up properly on the first real request.
  } finally {
    await rm(file, { force: true });
  }
}
