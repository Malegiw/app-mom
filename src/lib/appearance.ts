import { t } from "./i18n";
import { getSettings, onSettingsChange, type Settings, type ThemeChoice } from "./settings";

/**
 * Light or dark, the color theme, the reading size, and the page language, all written to <html>.
 * index.html does the same before the first paint so the page never flashes in the wrong colors:
 * keep the two in step.
 */

export const PALETTES = ["blue", "teal", "green", "plum", "coffee", "graphite"] as const;
export type Palette = (typeof PALETTES)[number];

export function paletteLabel(palette: Palette): string {
  return {
    blue: t("Biru klasik", "Classic blue"),
    teal: t("Laut", "Sea"),
    green: t("Hutan", "Forest"),
    plum: t("Anggur", "Plum"),
    coffee: t("Kopi", "Coffee"),
    graphite: t("Grafit", "Graphite"),
  }[palette];
}

const darkQuery = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null);

export const isDark = (choice: ThemeChoice): boolean => choice === "dark" || (choice === "system" && (darkQuery()?.matches ?? false));

export function applyAppearance(settings: Settings = getSettings()): void {
  const root = document.documentElement;
  root.dataset.theme = isDark(settings.theme) ? "dark" : "light";
  root.dataset.accent = (PALETTES as readonly string[]).includes(settings.palette) ? settings.palette : "blue";
  root.dataset.reading = settings.readingSize;
  root.lang = settings.uiLanguage;
  // The strip behind the status bar takes the color of the page.
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", isDark(settings.theme) ? "#14171c" : "#ffffff");
}

export function startAppearance(): void {
  applyAppearance();
  onSettingsChange(() => applyAppearance());
  darkQuery()?.addEventListener("change", () => applyAppearance());
}
