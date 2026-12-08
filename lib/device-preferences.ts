import { legacyDeviceStorageKey, readDeviceStorageKey } from "./device-storage-keys";
import type { Locale } from "./domain";
import { isFeedingIntervalMinutes, isStoredFeedingIntervalMinutes, type FeedingIntervals } from "./next-feeding";

export type Theme = "light" | "dark";
export type ThemePreference = "system" | Theme;

export const LOCALE_STORAGE_KEY = "bebestat-locale";
export const THEME_STORAGE_KEY = "bebestat-theme";
export const FEEDING_INTERVAL_STORAGE_KEYS: Record<keyof FeedingIntervals, string> = {
  breastMilkMinutes: "bebestat-next-feeding-breast-minutes-v2",
  formulaMinutes: "bebestat-next-feeding-formula-minutes-v2",
};
export const LEGACY_FEEDING_INTERVAL_STORAGE_KEYS: Record<keyof FeedingIntervals, string> = {
  breastMilkMinutes: "haruwa-next-feeding-breast-minutes",
  formulaMinutes: "haruwa-next-feeding-formula-minutes",
};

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
    locale: parseLocale(readDeviceStorageKey(storage, LOCALE_STORAGE_KEY)),
    theme: parseThemePreference(readDeviceStorageKey(storage, THEME_STORAGE_KEY)),
  };
}

export function saveLocale(storage: StorageWriter, locale: Locale) {
  storage.setItem(LOCALE_STORAGE_KEY, locale);
}

export function saveThemePreference(storage: StorageWriter, theme: ThemePreference) {
  storage.setItem(THEME_STORAGE_KEY, theme);
}

function readStoredMinutes(storage: StorageReader, key: string) {
  const raw = storage.getItem(key);
  return raw !== null && /^[1-9][0-9]{1,2}$/.test(raw) ? Number(raw) : null;
}

function readFeedingInterval(storage: StorageReader, field: keyof FeedingIntervals) {
  const saved = readStoredMinutes(storage, FEEDING_INTERVAL_STORAGE_KEYS[field]);
  if (saved !== null && isFeedingIntervalMinutes(saved)) return saved;
  const previousV2 = readStoredMinutes(storage, legacyDeviceStorageKey(FEEDING_INTERVAL_STORAGE_KEYS[field]));
  if (previousV2 !== null && isFeedingIntervalMinutes(previousV2)) return previousV2;
  const previous = readStoredMinutes(storage, LEGACY_FEEDING_INTERVAL_STORAGE_KEYS[field]);
  return isStoredFeedingIntervalMinutes(previous) ? previous : null;
}

export function readSavedFeedingIntervals(storage: StorageReader): Partial<FeedingIntervals> {
  function read(field: keyof FeedingIntervals) {
    try {
      return readFeedingInterval(storage, field);
    } catch {
      return null;
    }
  }
  const breastMilkMinutes = read("breastMilkMinutes");
  const formulaMinutes = read("formulaMinutes");
  return {
    ...(breastMilkMinutes !== null ? { breastMilkMinutes } : {}),
    ...(formulaMinutes !== null ? { formulaMinutes } : {}),
  };
}

export function resolveTheme(preference: ThemePreference, systemPrefersDark: boolean): Theme {
  return preference === "system" ? (systemPrefersDark ? "dark" : "light") : preference;
}
