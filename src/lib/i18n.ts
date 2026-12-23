import { getSettings } from "./settings";
import type { DetailLevel, Lang, MarkKind, Platform } from "./types";

/**
 * The interface speaks Indonesian and English. Every sentence is written next to its translation,
 * right where it is used, so neither language can fall behind: `t("Simpan", "Save")`.
 * The minutes and the exported files follow their own language setting, not this one.
 */

export const uiLang = (): Lang => (getSettings().uiLanguage === "en" ? "en" : "id");

export function t(id: string, en: string): string {
  return uiLang() === "en" ? en : id;
}

/** For numbers and lists in the interface language. */
export const uiLocale = (): string => (uiLang() === "en" ? "en-GB" : "id-ID");

export const formatNumber = (value: number): string => value.toLocaleString(uiLocale());

const PLATFORMS: Record<Platform, Record<Lang, string>> = {
  offline: { id: "Tatap muka", en: "In person" },
  teams: { id: "Microsoft Teams", en: "Microsoft Teams" },
  zoom: { id: "Zoom", en: "Zoom" },
  meet: { id: "Google Meet", en: "Google Meet" },
  other: { id: "Lainnya", en: "Other" },
};

export const PLATFORM_IDS = Object.keys(PLATFORMS) as Platform[];

export function platformLabel(platform: Platform, lang: Lang = uiLang()): string {
  return PLATFORMS[platform]?.[lang] ?? platform;
}

const MARKS: Record<MarkKind, Record<Lang, string>> = {
  important: { id: "Penting", en: "Important" },
  decision: { id: "Keputusan", en: "Decision" },
  action: { id: "Tindak lanjut", en: "Follow-up" },
  question: { id: "Pertanyaan", en: "Question" },
};

export const MARK_KINDS = Object.keys(MARKS) as MarkKind[];

export function markLabel(kind: MarkKind, lang: Lang = uiLang()): string {
  return MARKS[kind]?.[lang] ?? kind;
}

const UNTITLED: Record<Lang, string> = { id: "Rapat tanpa judul", en: "Untitled meeting" };

export const untitled = (): string => UNTITLED[uiLang()];

/** True while a meeting still has the name Notula gave it, in either language. */
export const isUntitled = (title: string): boolean => Object.values(UNTITLED).includes(title);

/** The name to show. The one Notula gave itself follows the language, a name from a person never changes. */
export const titleOf = (meeting: { title: string }, lang: Lang = uiLang()): string => (isUntitled(meeting.title) ? UNTITLED[lang] : meeting.title);

export const DETAIL_LEVELS: DetailLevel[] = ["brief", "standard", "full"];

export function detailLabel(level: DetailLevel): string {
  return { brief: t("Ringkas", "Brief"), standard: t("Standar", "Standard"), full: t("Lengkap", "Full") }[level];
}

export function detailHint(level: DetailLevel): string {
  return {
    brief: t("Satu halaman: inti pembahasan, keputusan, dan tugas.", "One page: the gist, the decisions, and the tasks."),
    standard: t("Setiap topik dengan poin pentingnya.", "Every topic with its main points."),
    full: t("Semua yang berarti: angka, alasan, usulan, dan siapa mengatakan apa.", "Everything of substance: figures, reasons, proposals, and who said what."),
  }[level];
}
