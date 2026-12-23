import { uiLang } from "./i18n";
import type { Lang, Meeting } from "./types";

/** 75 -> "01:15", 3725 -> "1:02:05". */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** "01:15" -> 75, "[1:02:05]" -> 3725. Null when the text holds no clock time. */
export function parseClock(text: string): number | null {
  const match = /(?:(\d{1,2}):)?(\d{1,3}):(\d{2})/.exec(text);
  if (!match) return null;
  return Number(match[1] ?? 0) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

/** 3725 -> "1 jam 2 menit" or "1 hr 2 min". */
export function formatDuration(totalSeconds: number, lang: Lang = uiLang()): string {
  const en = lang === "en";
  const minutes = Math.round(totalSeconds / 60);
  if (minutes <= 0) {
    if (totalSeconds > 0) return en ? "Under 1 min" : "Kurang dari 1 menit";
    return en ? "None yet" : "Belum ada";
  }
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const hours = en ? `${h} hr` : `${h} jam`;
  const rest = en ? `${m} min` : `${m} menit`;
  if (h === 0) return rest;
  return m === 0 ? hours : `${hours} ${rest}`;
}

const MONTHS: Record<Lang, string[]> = {
  id: ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
};
const DAYS: Record<Lang, string[]> = {
  id: ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"],
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
};

/** "2026-11-14" -> "Sabtu, 14 November 2026". Parsed by hand so the result never shifts with the time zone. */
export function formatDate(iso: string, withDay = true, lang: Lang = uiLang()): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return iso || (lang === "en" ? "No date yet" : "Tanggal belum diisi");
  const [, y, m, d] = match;
  const date = new Date(Number(y), Number(m) - 1, Number(d));
  const text = `${Number(d)} ${MONTHS[lang][Number(m) - 1]} ${y}`;
  return withDay ? `${DAYS[lang][date.getDay()]}, ${text}` : text;
}

/** "2026-11-14" -> "November 2026", the heading a meeting is listed under. */
export function formatMonth(iso: string, lang: Lang = uiLang()): string {
  const match = /^(\d{4})-(\d{2})/.exec(iso);
  return match ? `${MONTHS[lang][Number(match[2]) - 1]} ${match[1]}` : lang === "en" ? "No date" : "Tanpa tanggal";
}

export function formatTimeRange(meeting: Pick<Meeting, "startTime" | "endTime">, lang: Lang = uiLang()): string {
  if (!meeting.startTime) return "";
  return meeting.endTime ? `${meeting.startTime} ${lang === "en" ? "to" : "sampai"} ${meeting.endTime}` : meeting.startTime;
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
  if (bytes >= 1024 * 1024) return `${Math.round(bytes / 1024 / 1024)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function todayISO(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function nowHHMM(now = new Date()): string {
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

/** A file name that is safe on every platform: "Rapat Q3 / Anggaran" -> "Rapat-Q3-Anggaran". */
export function safeFileName(title: string): string {
  const cleaned = title
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, " ")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 80);
  return cleaned || "Notulen";
}

export function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}
