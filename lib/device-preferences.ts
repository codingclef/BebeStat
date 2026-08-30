import type { Locale } from "./domain";

export type Theme = "light" | "dark";
export type ThemePreference = "system" | Theme;

export const LOCALE_STORAGE_KEY = "haruwa-locale";
export const THEME_STORAGE_KEY = "haruwa-theme";

type StorageReader = Pick<Storage, "getItem">;
type StorageWriter = Pick<Storage, "setItem">;

export function parseLocale(value: string | null): Locale {
  return value === "ja" ? "ja" : "ko";
}

export function resolveInitialLocale(value: string | null, browserLanguages: readonly string[] = []): Locale {
  if (value === "ko" || value === "ja") return value;
  return browserLanguages.some((language) => language.toLowerCase().startsWith("ja")) ? "ja" : "ko";
}

export function documentLanguage(locale: Locale) {
  return locale === "ja" ? "ja-JP" : "ko-KR";
}

export function parseThemePreference(value: string | null): ThemePreference {
  return value === "light" || value === "dark" ? value : "system";
}

export function readDevicePreferences(storage: StorageReader) {
  return {
    locale: parseLocale(storage.getItem(LOCALE_STORAGE_KEY)),
    theme: parseThemePreference(storage.getItem(THEME_STORAGE_KEY)),
  };
}

export function saveLocale(storage: StorageWriter, locale: Locale) {
  storage.setItem(LOCALE_STORAGE_KEY, locale);
}

export function saveThemePreference(storage: StorageWriter, theme: ThemePreference) {
  storage.setItem(THEME_STORAGE_KEY, theme);
}

export function resolveTheme(preference: ThemePreference, systemPrefersDark: boolean): Theme {
  return preference === "system" ? (systemPrefersDark ? "dark" : "light") : preference;
}
