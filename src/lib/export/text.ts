import { formatDate, formatTimeRange } from "../format";
import { platformLabel, titleOf } from "../i18n";
import type { Lang, Meeting } from "../types";

/** The minutes as plain text, to paste into WhatsApp, Teams, or an email. */
export function minutesToText(meeting: Meeting, lang: Lang): string {
  const minutes = meeting.minutes;
  if (!minutes) return "";
  const say = (id: string, en: string) => (lang === "en" ? en : id);
  const blocks: string[] = [];
  const add = (heading: string, body: string | string[]) => {
    const lines = (Array.isArray(body) ? body : [body]).filter((line) => line.trim());
    if (lines.length > 0) blocks.push([heading, ...lines].join("\n"));
  };

  const range = formatTimeRange(meeting, lang);
  blocks.push([titleOf(meeting, lang), [formatDate(meeting.date, true, lang), range, platformLabel(meeting.platform, lang), meeting.location].filter(Boolean).join(", ")].join("\n"));
  const present = meeting.attendees.filter((person) => person.name.trim() && person.present).map((person) => person.name.trim());
  add(say("Hadir", "Present"), present.join(", "));
  add(say("Topik", "Topic"), minutes.topic);
  add(say("Tujuan", "Objectives"), minutes.objectives.map((item) => `- ${item}`));
  add(
    say("Pembahasan", "Discussion"),
    minutes.discussion.flatMap((item, index) => [`${index + 1}. ${item.heading}`, item.summary, ...item.points.map((point) => `- ${point}`)]),
  );
  add(say("Keputusan", "Decisions"), minutes.decisions.map((item, index) => `${index + 1}. ${item}`));
  add(
    say("Tindak lanjut", "Follow-ups"),
    minutes.actionItems.map((item) => {
      const details = [item.owner, item.due].filter((part) => part.trim()).join(", ");
      return `- ${item.task}${details ? ` (${details})` : ""}`;
    }),
  );
  add(say("Pertanyaan terbuka", "Open questions"), (minutes.openQuestions ?? []).map((item) => `- ${item.text}`));
  add(say("Rangkuman", "Summary"), minutes.summary);
  return blocks.join("\n\n");
}
