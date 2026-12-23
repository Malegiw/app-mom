import Anthropic from "@anthropic-ai/sdk";
import { meetingBrief, MinutesSchema, outputJsonSchema, systemPrompt, toMinutes, type GeneratedMinutes } from "./minutesPrompt";
import type { DetailLevel, Lang, Meeting } from "./types";
import { t } from "./i18n";

/**
 * Turns a transcript (plus any pictures from the meeting) into structured minutes with Claude.
 * The request goes straight from this browser to api.anthropic.com with the person's own API key.
 */

export { toMinutes };
export type { GeneratedMinutes };

const OUTPUT_SCHEMA = outputJsonSchema(false);

export interface ModelImage {
  /** Base64 JPEG data, without the data URL prefix. */
  base64: string;
}

export interface GenerateOptions {
  apiKey: string;
  model: string;
  language: Lang;
  detail?: DetailLevel;
  meeting: Meeting;
  images: ModelImage[];
  signal?: AbortSignal;
  /** Called with the number of characters written so far, to show that work is progressing. */
  onProgress?: (characters: number) => void;
}

export class SummaryError extends Error {}

export async function generateMinutes(options: GenerateOptions): Promise<GeneratedMinutes> {
  const { apiKey, model, language, detail, meeting, images, signal, onProgress } = options;
  if (!apiKey) throw new SummaryError(t("Kunci API Claude belum diisi di Pengaturan.", "The Claude API key is missing in Settings."));
  if (meeting.segments.length === 0) throw new SummaryError(t("Transkrip masih kosong. Rekam, impor, atau tempel transkrip lebih dulu.", "The transcript is still empty. Record, import, or paste one first."));

  // The key belongs to the person using this device and never leaves it except to reach Anthropic,
  // which is what makes a direct browser call acceptable here.
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });

  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  images.forEach((image, index) => {
    content.push({ type: "text", text: `Picture ${index + 1}:` });
    content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: image.base64 } });
  });
  content.push({ type: "text", text: meetingBrief(meeting, images.length) });

  // Haiku has no server-side fallback; the other models retry a declined request on a fallback model.
  const supportsFallback = !model.startsWith("claude-haiku");

  try {
    const stream = client.beta.messages.stream(
      {
        model,
        max_tokens: 32000,
        system: systemPrompt(language, false, detail),
        messages: [{ role: "user", content }],
        output_config: { effort: "medium", format: { type: "json_schema", schema: OUTPUT_SCHEMA } },
        ...(supportsFallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      },
      { signal },
    );
    if (onProgress) stream.on("text", (_delta, snapshot) => onProgress(snapshot.length));
    const message = await stream.finalMessage();

    if (message.stop_reason === "refusal") {
      throw new SummaryError(t("Claude menolak memproses rapat ini. Periksa isi transkrip, lalu coba lagi.", "Claude declined to process this meeting. Check the transcript, then try again."));
    }
    if (message.stop_reason === "max_tokens") {
      throw new SummaryError(t("Notulen terpotong karena terlalu panjang. Coba ringkas transkrip atau bagi rapat menjadi dua.", "The minutes were cut off because they are too long. Shorten the transcript or split the meeting in two."));
    }

    const json = message.content
      .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === "text")
      .map((block) => block.text)
      .join("");
    const parsed = MinutesSchema.safeParse(JSON.parse(json));
    if (!parsed.success) throw new SummaryError(t("Jawaban Claude tidak sesuai format notulen. Coba buat ulang.", "Claude's answer did not follow the minutes format. Try again."));
    return parsed.data;
  } catch (error) {
    if (error instanceof SummaryError) throw error;
    if (error instanceof Anthropic.APIUserAbortError) throw error;
    if (error instanceof Anthropic.AuthenticationError) {
      throw new SummaryError(t("Kunci API Claude tidak valid. Periksa kembali di Pengaturan.", "The Claude API key is not valid. Check it in Settings."));
    }
    if (error instanceof Anthropic.PermissionDeniedError) {
      throw new SummaryError(t("Kunci API ini tidak punya akses ke model yang dipilih. Pilih model lain di Pengaturan.", "This API key has no access to the chosen model. Choose another one in Settings."));
    }
    if (error instanceof Anthropic.RateLimitError) {
      throw new SummaryError(t("Batas permintaan Claude tercapai. Tunggu sebentar, lalu coba lagi.", "Claude's rate limit was reached. Wait a moment, then try again."));
    }
    if (error instanceof Anthropic.BadRequestError) {
      throw new SummaryError(`${t("Permintaan ditolak oleh Claude", "Claude rejected the request")}: ${error.message}`);
    }
    if (error instanceof Anthropic.APIConnectionError) {
      throw new SummaryError(t("Tidak bisa menghubungi Claude. Periksa koneksi internet, lalu coba lagi.", "Claude cannot be reached. Check your internet connection, then try again."));
    }
    if (error instanceof Anthropic.APIError) {
      throw new SummaryError(t(`Claude sedang bermasalah (${error.status ?? "tanpa kode"}). Coba lagi beberapa saat lagi.`, `Claude is having trouble (${error.status ?? "no code"}). Try again in a while.`));
    }
    if (error instanceof SyntaxError) throw new SummaryError(t("Jawaban Claude tidak lengkap. Coba buat ulang.", "Claude's answer is incomplete. Try again."));
    throw error;
  }
}
