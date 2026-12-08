import { describe, expect, it } from "vitest";
import {
  FEEDING_INTERVAL_STORAGE_KEYS,
  LEGACY_FEEDING_INTERVAL_STORAGE_KEYS,
  LOCALE_STORAGE_KEY,
  THEME_STORAGE_KEY,
  parseLocale,
  parseThemePreference,
  readDevicePreferences,
  readSavedFeedingIntervals,
  resolveInitialLocale,
  resolveTheme,
  saveLocale,
  saveThemePreference,
} from "./device-preferences";

describe("device preferences", () => {
  it("falls back safely when stored values are missing or invalid", () => {
    expect(parseLocale(null)).toBe("ko");
    expect(parseLocale("en")).toBe("ko");
    expect(parseThemePreference(null)).toBe("system");
    expect(parseThemePreference("sepia")).toBe("system");
  });

  it("reads and writes the supported device-local values", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    };

    saveLocale(storage, "ja");
    saveThemePreference(storage, "dark");

    expect(values.get(LOCALE_STORAGE_KEY)).toBe("ja");
    expect(values.get(THEME_STORAGE_KEY)).toBe("dark");
    expect(readDevicePreferences(storage)).toEqual({ locale: "ja", theme: "dark" });
  });

  it("reads earlier preferences and v2 intervals until a current value is saved", () => {
    const values = new Map([
      ["haruwa-locale", "ja"], ["haruwa-theme", "dark"],
      ["haruwa-next-feeding-breast-minutes-v2", "470"], ["haruwa-next-feeding-breast-minutes", "45"],
    ]);
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    };

    expect(readDevicePreferences(storage)).toEqual({ locale: "ja", theme: "dark" });
    expect(readSavedFeedingIntervals(storage)).toEqual({ breastMilkMinutes: 470 });
    saveLocale(storage, "ko");
    expect(readDevicePreferences(storage).locale).toBe("ko");
  });

  it("resolves system theme without changing the saved preference", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  it("reads every previously selectable interval without rewriting it", () => {
    for (let minutes = 30; minutes <= 480; minutes += 15) {
      const storage = { getItem: (key: string) => Object.values(LEGACY_FEEDING_INTERVAL_STORAGE_KEYS).includes(key) ? String(minutes) : null };
      expect(readSavedFeedingIntervals(storage)).toEqual({ breastMilkMinutes: minutes, formulaMinutes: minutes });
    }
  });

  it("prefers each valid recent value and leaves unset values out of the import", () => {
    const values = new Map([
      [FEEDING_INTERVAL_STORAGE_KEYS.breastMilkMinutes, "470"],
      [FEEDING_INTERVAL_STORAGE_KEYS.formulaMinutes, "165"],
      [LEGACY_FEEDING_INTERVAL_STORAGE_KEYS.breastMilkMinutes, "45"],
      [LEGACY_FEEDING_INTERVAL_STORAGE_KEYS.formulaMinutes, "200"],
    ]);
    expect(readSavedFeedingIntervals({ getItem: (key) => values.get(key) ?? null }))
      .toEqual({ breastMilkMinutes: 470, formulaMinutes: 200 });
    expect(readSavedFeedingIntervals({ getItem: () => null })).toEqual({});
  });

  it.each([null, "30.0", "0x1e", "15", "50", "490", "495", "31", "corrupt"])("excludes only the invalid interval %s", (raw) => {
    expect(readSavedFeedingIntervals({
      getItem: (key) => key === LEGACY_FEEDING_INTERVAL_STORAGE_KEYS.formulaMinutes ? "165" : raw,
    })).toEqual({ formulaMinutes: 165 });
  });

  it("excludes an unreadable interval while reading the other setting", () => {
    expect(readSavedFeedingIntervals({
      getItem: (key) => {
        if (key === FEEDING_INTERVAL_STORAGE_KEYS.formulaMinutes) throw new Error("Storage unavailable");
        return key === LEGACY_FEEDING_INTERVAL_STORAGE_KEYS.breastMilkMinutes ? "45" : null;
      },
    })).toEqual({ breastMilkMinutes: 45 });
  });

  it("uses a saved locale first and otherwise follows a Japanese device", () => {
    expect(resolveInitialLocale("ko", ["ja-JP"])).toBe("ko");
    expect(resolveInitialLocale(null, ["ja-JP", "en-US"])).toBe("ja");
    expect(resolveInitialLocale(null, ["en-US"])).toBe("ko");
  });
});
