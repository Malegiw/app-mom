import { z } from "zod";
import { t } from "./i18n";
import { CitedSchema, meetingBrief, systemPrompt, type GeneratedMinutesWithVisuals } from "./minutesPrompt";
import type { DetailLevel, Lang, Meeting } from "./types";

/**
 * The subscription path. Claude subscriptions (Pro, Max) cannot be used by an app through the API,
 * so Notula prepares one prompt, the person pastes it into claude.ai under their own plan, and then
 * pastes Claude's reply back here. Nothing is sent from this app and no API key or extra credit is used.
 */

const text = z.string().default("");
const time = z.string().nullish().catch("").transform((value) => value ?? "");
const lenient = z.object({
  title: text,
  topic: text,
  opening: text,
  objectives: z.array(z.string()).default([]),
  discussion: z.array(z.object({ heading: text, at: time, summary: text, points: z.array(CitedSchema).default([]) })).default([]),
  decisions: z.array(CitedSchema).default([]),
  actionItems: z.array(z.object({ task: text, owner: text, due: text, at: time })).default([]),
  openQuestions: z.array(CitedSchema).default([]),
  summary: text,
  attendees: z.array(z.object({ name: text, role: text })).default([]),
  imageCaptions: z.array(z.object({ index: z.number(), caption: text })).default([]),
  visuals: z.array(z.object({ title: text, caption: text, svg: text })).catch([]),
});

const replyFormat = (withVisuals: boolean) => `Reply with a single JSON object and nothing else: no introduction, no closing remark. Put it in one code block so it can be copied in one step. Use exactly these keys; every key must be present:

{
  "title": "",
  "topic": "",
  "opening": "",
  "objectives": [""],
  "discussion": [{ "heading": "", "at": "", "summary": "", "points": [{ "text": "", "at": "" }] }],
  "decisions": [{ "text": "", "at": "" }],
  "actionItems": [{ "task": "", "owner": "", "due": "", "at": "" }],
  "openQuestions": [{ "text": "", "at": "" }],
  "summary": "",
  "attendees": [{ "name": "", "role": "" }],
  "imageCaptions": []${withVisuals ? `,
  "visuals": [{ "title": "", "caption": "", "svg": "" }]` : ""}
}

No pictures are attached in this conversation, so "imageCaptions" must be an empty list.${withVisuals ? " Inside the JSON, write every SVG attribute value with single quotes (for example <rect fill='#0F4C81'/>) and put each SVG on one line, so the JSON stays valid." : ""}`;

export class HandoffError extends Error {}

/** One message for claude.ai or the Claude app: the instructions, the meeting, and how to answer. */
export function buildHandoffPrompt(meeting: Meeting, language: Lang, detail: DetailLevel = "standard", withVisuals = true): string {
  if (meeting.segments.length === 0) throw new HandoffError(t("Transkrip masih kosong. Rekam, impor, atau tempel transkrip lebih dulu.", "The transcript is still empty. Record, import, or paste one first."));
  return `${systemPrompt(language, withVisuals, detail)}\n\n${replyFormat(withVisuals)}\n\n${meetingBrief(meeting, 0)}`;
}

/** Finds the JSON object in whatever the person pasted: a bare object, a code block, or text around it. */
function extractJson(raw: string): string | null {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : raw;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  return start >= 0 && end > start ? candidate.slice(start, end + 1) : null;
}

export function parseHandoffReply(raw: string): GeneratedMinutesWithVisuals {
  if (!raw.trim()) throw new HandoffError(t("Tempel jawaban Claude di kolom itu lebih dulu.", "Paste Claude's answer into that field first."));
  const json = extractJson(raw);
  if (!json) throw new HandoffError(t("Tidak ada data notulen di teks itu. Salin seluruh jawaban Claude, termasuk tanda kurung kurawal di awal dan akhir.", "That text holds no minutes. Copy Claude's whole answer, including the curly brackets at the start and end."));
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new HandoffError(t("Jawaban Claude terpotong atau formatnya rusak. Minta Claude mengirim ulang JSON-nya, lalu salin seluruhnya.", "Claude's answer is cut off or malformed. Ask Claude to send the JSON again, then copy all of it."));
  }
  const parsed = lenient.safeParse(data);
  if (!parsed.success) throw new HandoffError(t("Isi jawaban tidak sesuai format notulen. Minta Claude mengikuti format JSON yang diminta.", "The answer does not follow the minutes format. Ask Claude to use the JSON format in the prompt."));
  const result = parsed.data;
  const empty = !result.topic && !result.opening && !result.summary && result.discussion.length === 0 && result.decisions.length === 0;
  if (empty) throw new HandoffError(t("Jawaban Claude tidak berisi notulen. Periksa bahwa yang disalin adalah jawaban terakhir.", "Claude's answer holds no minutes. Check that you copied the latest answer."));
  return { ...result, imageCaptions: [] };
}
