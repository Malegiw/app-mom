import { formatClock, formatDate, formatDuration, formatTimeRange } from "../format";
import { platformLabel, t } from "../i18n";
import type { Lang, Meeting } from "../types";

export interface ExportImage {
  name: string;
  caption: string;
  /** Full data URL, "data:image/jpeg;base64,...". */
  dataUrl: string;
  width: number;
  height: number;
  type: "jpg" | "png";
}

/** Everything an exporter needs, gathered up front so the builders stay free of browser APIs. */
export interface ExportBundle {
  meeting: Meeting;
  images: ExportImage[];
  /** The one-page visual summary drawn by the app, when minutes exist. */
  visual: ExportImage | null;
  /** Pictures Claude drew for the minutes. Their captions read "Title. What it shows." */
  drawings: ExportImage[];
  organization: string;
  /** Language of the headings and labels: the one the minutes are written in. */
  language?: Lang;
}

/** Picks the label in the language of the document: `L("Tujuan", "Objectives")`. */
export const labeler =
  (lang: Lang = "id") =>
  (id: string, en: string): string =>
    lang === "en" ? en : id;

/** "Teks (12:34)", with the time left out when there is none. */
export const withClock = (text: string, at: number | null | undefined): string => (at === null || at === undefined ? text : `${text} (${formatClock(at)})`);

/** Whether any part of the minutes points back to a moment in the meeting. */
export function hasTimes(meeting: Meeting): boolean {
  const minutes = meeting.minutes;
  if (!minutes) return false;
  const known = (at: number | null | undefined) => at !== null && at !== undefined;
  return (minutes.decisionTimes ?? []).some(known) || minutes.actionItems.some((item) => known(item.at)) || minutes.discussion.some((item) => known(item.at));
}

export type ExportKind = "docx" | "xlsx" | "pptx";

export const EXPORT_INFO: Record<ExportKind, { label: string; extension: string; mime: string }> = {
  docx: {
    label: "Word",
    extension: "docx",
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  },
  xlsx: {
    label: "Excel",
    extension: "xlsx",
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  },
  pptx: {
    label: "PowerPoint",
    extension: "pptx",
    mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  },
};

export function exportDescription(kind: ExportKind): string {
  if (kind === "docx") return t("Notulen lengkap dengan gambar, daftar hadir, dan transkrip", "Full minutes with pictures, attendance, and transcript");
  if (kind === "xlsx") return t("Tabel tindak lanjut, keputusan, daftar hadir, dan transkrip", "Tables of follow-ups, decisions, attendance, and transcript");
  return t("Slide ringkasan siap presentasi", "Summary slides, ready to present");
}

export function presentCount(meeting: Meeting): number {
  return meeting.attendees.filter((attendee) => attendee.name.trim() && attendee.present).length;
}

export function namedAttendees(meeting: Meeting) {
  return meeting.attendees.filter((attendee) => attendee.name.trim());
}

/** Label and value pairs for the details block at the top of every export. */
export function metaRows(meeting: Meeting, lang: Lang = "id"): [string, string][] {
  const L = labeler(lang);
  const rows: [string, string][] = [
    [L("Tanggal", "Date"), formatDate(meeting.date, true, lang)],
    [L("Waktu", "Time"), formatTimeRange(meeting, lang) || "-"],
    [L("Pelaksanaan", "Held via"), platformLabel(meeting.platform, lang)],
    [L("Lokasi atau tautan", "Location or link"), meeting.location || "-"],
    [L("Pemimpin rapat", "Chaired by"), meeting.organizer || "-"],
    [L("Notulis", "Minutes by"), meeting.notetaker || "-"],
  ];
  if (meeting.durationSec > 0) rows.push([L("Durasi", "Duration"), formatDuration(meeting.durationSec, lang)]);
  const named = namedAttendees(meeting).length;
  if (named > 0) rows.push([L("Kehadiran", "Attendance"), L(`${presentCount(meeting)} dari ${named} orang hadir`, `${presentCount(meeting)} of ${named} present`)]);
  return rows;
}

export function subtitleLine(meeting: Meeting, lang: Lang = "id"): string {
  return [formatDate(meeting.date, true, lang), formatTimeRange(meeting, lang), platformLabel(meeting.platform, lang)].filter(Boolean).join("  |  ");
}
