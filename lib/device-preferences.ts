import type { Locale } from "./domain";
import { DEFAULT_FEEDING_INTERVALS, isFeedingIntervalMinutes, type FeedingIntervals } from "./next-feeding";

export type Theme = "light" | "dark";
export type ThemePreference = "system" | Theme;

export const LOCALE_STORAGE_KEY = "haruwa-locale";
export const THEME_STORAGE_KEY = "haruwa-theme";
export const DISMISSED_DEVELOPMENT_GUIDES_STORAGE_KEY = "haruwa-dismissed-development-guides-daily-v1";
export const FEEDING_INTERVAL_STORAGE_KEYS: Record<keyof FeedingIntervals, string> = {
  breastMilkMinutes: "haruwa-next-feeding-breast-minutes-v2",
  formulaMinutes: "haruwa-next-feeding-formula-minutes-v2",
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

function readStoredMinutes(storage: StorageReader, key: string) {
  const raw = storage.getItem(key);
  return raw !== null && /^[1-9][0-9]{1,2}$/.test(raw) ? Number(raw) : null;
}

function readFeedingInterval(storage: StorageReader, field: keyof FeedingIntervals) {
  const saved = readStoredMinutes(storage, FEEDING_INTERVAL_STORAGE_KEYS[field]);
  if (saved !== null && isFeedingIntervalMinutes(saved)) return saved;
  const previous = readStoredMinutes(storage, LEGACY_FEEDING_INTERVAL_STORAGE_KEYS[field]);
  if (previous !== null) {
    const wasSelectable = previous >= 30 && previous <= 480 && previous % 15 === 0;
    if (wasSelectable || isFeedingIntervalMinutes(previous)) return previous;
  }
  return DEFAULT_FEEDING_INTERVALS[field];
}

export function readFeedingIntervals(storage: StorageReader): FeedingIntervals {
  function read(field: keyof FeedingIntervals) {
    try {
      return readFeedingInterval(storage, field);
    } catch {
      return DEFAULT_FEEDING_INTERVALS[field];
    }
  }
  return { breastMilkMinutes: read("breastMilkMinutes"), formulaMinutes: read("formulaMinutes") };
}

export async function updateFeedingInterval(storage: StorageReader & StorageWriter, field: keyof FeedingIntervals, change: (current: number) => number) {
  const key = FEEDING_INTERVAL_STORAGE_KEYS[field];
  const update = () => {
    const current = readFeedingInterval(storage, field);
    const next = change(current);
    if (next !== current && isFeedingIntervalMinutes(next)) storage.setItem(key, String(next));
  };
  if (typeof navigator !== "undefined" && navigator.locks) {
    await navigator.locks.request(key, { signal: AbortSignal.timeout(3_000) }, update);
  } else {
    // shortcut: browsers without Web Locks use last-write-wins, add an IndexedDB fallback if these become supported targets.
    update();
  }
}

export function readDismissedDevelopmentGuides(storage: StorageReader, dateKey: string) {
  try {
    const value: unknown = JSON.parse(storage.getItem(DISMISSED_DEVELOPMENT_GUIDES_STORAGE_KEY) ?? "null");
    if (!value || typeof value !== "object" || !("date" in value) || !("keys" in value) || value.date !== dateKey || !Array.isArray(value.keys)) return [];
    return [...new Set(value.keys.filter((item): item is string => typeof item === "string"))].slice(-100);
  } catch {
    return [];
  }
}

export function saveDismissedDevelopmentGuides(storage: StorageWriter, dateKey: string, keys: readonly string[]) {
  storage.setItem(DISMISSED_DEVELOPMENT_GUIDES_STORAGE_KEY, JSON.stringify({ date: dateKey, keys: [...new Set(keys)].slice(-100) }));
}

export function resolveTheme(preference: ThemePreference, systemPrefersDark: boolean): Theme {
  return preference === "system" ? (systemPrefersDark ? "dark" : "light") : preference;
}
