import { z } from "zod";
import { formatClock, formatDate, formatTimeRange, parseClock } from "./format";
import { isUntitled, platformLabel } from "./i18n";
import { segmentsToText } from "./transcript";
import type { DetailLevel, Lang, MarkKind, Meeting, Minutes, Segment } from "./types";

/**
 * The parts of minute-writing that do not need the Anthropic SDK: the instructions, the meeting brief,
 * and the shape of the answer. Both the API path (summarize.ts) and the subscription path
 * (handoff.ts, where the person pastes the prompt into claude.ai) build on this file.
 */

/**
 * A statement and the clock time of the passage it rests on, "12:34". A plain sentence is accepted
 * too, because an answer pasted from claude.ai does not always follow the format to the letter.
 */
const time = z.string().nullish().catch("").transform((value) => value ?? "");
export const CitedSchema = z
  .union([z.string(), z.object({ text: z.string(), at: time })])
  .transform((value) => (typeof value === "string" ? { text: value, at: "" } : value));

export const MinutesSchema = z.object({
  title: z.string(),
  topic: z.string(),
  opening: z.string(),
  objectives: z.array(z.string()),
  discussion: z.array(z.object({ heading: z.string(), at: time, summary: z.string(), points: z.array(CitedSchema) })),
  decisions: z.array(CitedSchema),
  actionItems: z.array(z.object({ task: z.string(), owner: z.string(), due: z.string(), at: time })),
  openQuestions: z.array(CitedSchema).default([]),
  summary: z.string(),
  attendees: z.array(z.object({ name: z.string(), role: z.string() })),
  imageCaptions: z.array(z.object({ index: z.number(), caption: z.string() })),
});

export type GeneratedMinutes = z.infer<typeof MinutesSchema>;

/** One picture Claude draws for the minutes, as a self-contained SVG document. */
export const VisualSchema = z.object({ title: z.string(), caption: z.string(), svg: z.string() });
export type GeneratedVisual = z.infer<typeof VisualSchema>;

/** The answer when pictures are requested too. A missing or malformed list becomes an empty one. */
export const MinutesWithVisualsSchema = MinutesSchema.extend({ visuals: z.array(VisualSchema).catch([]) });
export type GeneratedMinutesWithVisuals = z.infer<typeof MinutesWithVisualsSchema>;

const text = { type: "string" } as const;
const list = (items: object) => ({ type: "array", items }) as const;
const object = (properties: Record<string, object>) =>
  ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false }) as const;

const cited = object({ text, at: text });

/** The same shape as the schemas above, as the JSON Schema that constrains Claude's answer. */
export function outputJsonSchema(withVisuals: boolean): Record<string, unknown> {
  const fields: Record<string, object> = {
    title: text,
    topic: text,
    opening: text,
    objectives: list(text),
    discussion: list(object({ heading: text, at: text, summary: text, points: list(cited) })),
    decisions: list(cited),
    actionItems: list(object({ task: text, owner: text, due: text, at: text })),
    openQuestions: list(cited),
    summary: text,
    attendees: list(object({ name: text, role: text })),
    imageCaptions: list(object({ index: { type: "integer" }, caption: text })),
  };
  if (withVisuals) fields.visuals = list(object({ title: text, caption: text, svg: text }));
  return object(fields);
}

/** Added to the instructions when Claude should also draw pictures. Colors match src/lib/brand.ts. */
export function visualsInstructions(language: Lang): string {
  return `
- visuals: one to three pictures that let a reader take in the meeting at a glance. Choose what this meeting calls for: the flow of a process or decision that was discussed, a timeline of the follow-ups with owners and dates, a comparison of options that were weighed, a map from a problem to its causes and the agreed fix, or a simple chart when the meeting gave real numbers. Each picture explains one idea. Do not show the same content twice, and do not restate the whole minutes. Readers expect a picture with their minutes, so give at least one whenever the meeting reached a decision, assigned a follow-up, or walked through a process. A short meeting gets one picture; return an empty list only when the transcript has nothing of substance to show.

Each visual has a title (a few words), a caption (one sentence on what it shows), and svg: one complete, self-contained SVG document. The picture is turned into an image and placed in Word and PowerPoint files, so follow these rules exactly:
  - Root element: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" width="1600" height="900">, and the first child is a white rectangle covering the whole canvas.
  - Design: make it look finished, like a slide a designer made. Start with a full-width navy #0B2239 header band (about 140px tall) holding the picture's title in white, with a 6px orange #FE5000 line under it. Below it, use several distinct shapes: rounded rectangles (rx 24) for cards, numbered circles for steps, thick arrows or connector lines for flow, and a big number or short bold phrase in each card. Vary the shapes and the fills so the picture is not a column of identical boxes.
  - Colors: blue #0F4C81 and mid blue #3A7CB8 for the main shapes, sky #CFE1F2 and soft orange #FFD9C7 for card fills, orange #FE5000 for the one thing the reader should notice first, navy #0B2239 for text on light fills, #46586B for secondary text, #D5DCE4 for lines, white for text on blue, navy, or orange fills (orange fill with white text only at 28px bold or larger). Use at least three different fills in every picture. No gradients, shadows, filters, or opacity tricks.
  - Text: font-family="Helvetica, Arial, sans-serif". At least 44px for the heading of the picture and 28px for every label. SVG does not wrap text, so break each label yourself into <tspan> lines of about 26 characters at most, and size every box to fit its lines with 24px of padding. White text on blue shapes, #0B2239 on light shapes and on orange.
  - Layout: keep 60px clear at every edge (the header band excepted). Plan positions on a grid before writing. No text or shape may overlap another or run outside its box or the canvas. Arrows go between boxes, never across text.
  - Use only rect, circle, ellipse, line, polyline, polygon, path, text, tspan, g, defs, and marker. No image, foreignObject, script, style, link, font, or animation elements, and nothing loaded from outside the document.
  - Write every label in ${LANGUAGE_NAME[language]}, and use only facts from this meeting.`;
}

export const LANGUAGE_NAME: Record<Lang, string> = { id: "Bahasa Indonesia", en: "English" };

export function systemPrompt(language: Lang, withVisuals = false, detail: DetailLevel = "standard"): string {
  return `${baseInstructions(language, detail)}${withVisuals ? visualsInstructions(language) : ""}`;
}

const DETAIL: Record<DetailLevel, string> = {
  brief: `How thorough: brief. The reader wants the outcome in about one page. Give each subject one or two sentences and at most three points, and leave out side remarks. Every decision and every follow-up still belongs in the minutes.`,
  standard: `How thorough: standard. Cover every subject with its substance and reasoning, and give the key points of each. Leave out small talk and repetition.`,
  full: `How thorough: complete. The reader wants everything of substance, as if they had been in the room.
- Before writing, go through the transcript from the first line to the last and note each passage that carries information. When you are done, every one of those passages must be reflected somewhere in the minutes.
- Split the discussion into as many subjects as the meeting really had, in order. Do not fold separate subjects into one heading.
- In each summary, give the background, what was said and by whom, the options weighed, the objections, and why it ended the way it did. Use several sentences, and more than one paragraph (separated by a blank line) when the subject calls for it.
- In points, record every figure, date, amount, name, place, condition, example, risk, and commitment that was mentioned, one per item, with no upper limit on the number of points.
- Thorough does not mean padded: say each thing once, and add nothing that was not said.`,
};

function baseInstructions(language: Lang, detail: DetailLevel): string {
  return `You write the official minutes of a meeting from its transcript. The minutes are exported to Word, Excel, and PowerPoint and sent to the attendees and to people who were not in the room, so they must stand on their own: someone who missed the meeting should understand what was discussed, what was decided, and who does what next.

Write every field in ${LANGUAGE_NAME[language]}, in a clear, professional register, whatever language the transcript is in. Keep names, product names, and figures exactly as spoken.

Work only from the transcript, the meeting details, and the attached pictures. The transcript may come from automatic speech recognition, so expect misheard words, missing punctuation, and generic speaker labels such as "Pembicara 1"; read through those errors for the intended meaning, and do not carry obvious recognition mistakes into the minutes. Do not invent decisions, owners, dates, or attendees. When something is not stated, leave that field as an empty string or an empty list. A short or thin transcript should produce short minutes, whatever the level of detail asked for.

Accuracy comes before completeness. Copy figures, dates, and names from the transcript instead of recalling them. When recognition makes a name or a figure doubtful, keep your best reading and add "${language === "en" ? "(to be checked)" : "(perlu dicek)"}" right after it.

${DETAIL[detail]}

Times: each line of the transcript may begin with a clock time such as [12:34]. Wherever a field has "at", give the time of the line where that thing was said, copied exactly from the transcript without the brackets. For a decision or a follow-up, use the line where it was settled, not where it was first raised. Use an empty string when the transcript has no times or no single line fits. Never estimate a time. Do not write times inside the sentences themselves.

Flagged moments: the brief may list moments that a person in the room marked while listening. Something they cared about was being said around that time. Make sure it is covered, under decisions, follow-ups, or open questions when the transcript bears that out. The flag is a hint about where to look, not evidence by itself.

The fields:
- title: a short, specific title for the meeting. If the given title is already specific, return it unchanged.
- topic: the main subject of the meeting, in one sentence.
- opening: one short paragraph on how the meeting opened: who led it, the context, and what was put on the table.
- objectives: what the meeting set out to achieve, stated or clearly implied.
- discussion: the body of the minutes. One entry per agenda item or subject, in the order discussed. Each has a heading, the time it began (at), a summary that explains the substance and the reasoning, and the key points as short standalone sentences, each with its own time. Attribute positions to the people who held them when the transcript makes that clear.
- decisions: what was agreed, one decision per item, with its time.
- actionItems: follow-ups with the task, the owner, and the due date as stated in the meeting. Leave owner or due empty when not mentioned.
- openQuestions: questions and issues that were raised and not settled by the end of the meeting. Return an empty list when everything was settled.
- summary: a closing paragraph that recaps the outcome and the next steps.
- attendees: the people who took part. Start from the attendee list in the meeting details and add anyone else who clearly speaks or is addressed as present. Give the role when it is evident, otherwise an empty string. Do not list generic speaker labels as people.
- imageCaptions: one entry per attached picture, using its number, with a one-sentence caption that says what the picture shows and how it relates to the discussion. Return an empty list when no pictures are attached.`;
}

const FLAG: Record<MarkKind, string> = { important: "important", decision: "a decision", action: "a follow-up", question: "an open question" };

function flaggedMoments(meeting: Meeting): string {
  const marks = meeting.marks ?? [];
  if (marks.length === 0) return "";
  return `<flagged_moments>\n${marks.map((mark) => `[${formatClock(mark.at)}] marked as ${FLAG[mark.kind]}`).join("\n")}\n</flagged_moments>\n\n`;
}

export function meetingBrief(meeting: Meeting, imageCount: number): string {
  const known = meeting.attendees.filter((attendee) => attendee.name.trim());
  const lines = [
    `Title: ${isUntitled(meeting.title) ? "not given yet" : meeting.title}`,
    `Date: ${formatDate(meeting.date, true, "id")}`,
    `Time: ${formatTimeRange(meeting, "id") || "not recorded"}`,
    `Held via: ${platformLabel(meeting.platform, "id")}`,
    `Location or link: ${meeting.location || "not recorded"}`,
    `Chaired by: ${meeting.organizer || "not recorded"}`,
    `Attendee list entered so far: ${
      known.length > 0 ? known.map((a) => (a.role ? `${a.name} (${a.role})` : a.name)).join("; ") : "none"
    }`,
    `Pictures attached: ${imageCount}`,
  ];
  return `<meeting_details>\n${lines.join("\n")}\n</meeting_details>\n\n${flaggedMoments(meeting)}<transcript>\n${segmentsToText(meeting.segments)}\n</transcript>\n\nWrite the minutes of this meeting.`;
}

/**
 * Checks a cited time against the transcript and returns the start of the passage it falls in, or
 * null when the transcript has nothing there. A wrong time is worse than none.
 */
export function citeTime(raw: string, segments: Segment[]): number | null {
  const seconds = parseClock(raw);
  if (seconds === null) return null;
  let found: number | null = null;
  let last = 0;
  for (const { start } of segments) {
    if (start === null) continue;
    last = Math.max(last, start);
    if (start < seconds + 1 && (found === null || start > found)) found = start;
  }
  return found === null || seconds > last + 120 ? null : found;
}

export interface MinutesOrigin {
  /** The transcript the minutes were written from, used to check the cited times. */
  segments?: Segment[];
  language?: Lang;
  detail?: DetailLevel;
}

/** Maps the model's answer onto the stored minutes shape. */
export function toMinutes(generated: GeneratedMinutes, model: string, origin: MinutesOrigin = {}): Minutes {
  const segments = origin.segments ?? [];
  const at = (raw: string) => citeTime(raw, segments);
  const clean = (items: string[]) => items.map((item) => item.trim()).filter(Boolean);
  const cite = (items: { text: string; at: string }[]) => items.map((item) => ({ text: item.text.trim(), at: at(item.at) })).filter((item) => item.text);
  const withTime = (seconds: number | null) => (seconds === null ? {} : { at: seconds });

  const decisions = cite(generated.decisions);
  return {
    topic: generated.topic.trim(),
    opening: generated.opening.trim(),
    objectives: clean(generated.objectives),
    discussion: generated.discussion
      .map((item) => {
        const points = cite(item.points);
        return {
          heading: item.heading.trim(),
          summary: item.summary.trim(),
          points: points.map((point) => point.text),
          pointTimes: points.map((point) => point.at),
          ...withTime(at(item.at)),
        };
      })
      .filter((item) => item.heading || item.summary || item.points.length > 0),
    decisions: decisions.map((item) => item.text),
    decisionTimes: decisions.map((item) => item.at),
    actionItems: generated.actionItems
      .map((item) => ({ task: item.task.trim(), owner: item.owner.trim(), due: item.due.trim(), ...withTime(at(item.at)) }))
      .filter((item) => item.task),
    openQuestions: cite(generated.openQuestions).map((item) => ({ text: item.text, ...withTime(item.at) })),
    summary: generated.summary.trim(),
    generatedAt: Date.now(),
    source: "ai",
    model,
    ...(origin.language ? { language: origin.language } : {}),
    ...(origin.detail ? { detail: origin.detail } : {}),
  };
}
