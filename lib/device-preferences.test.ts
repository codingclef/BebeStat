import { describe, expect, it } from "vitest";
import {
  DISMISSED_DEVELOPMENT_GUIDES_STORAGE_KEY,
  FEEDING_INTERVAL_STORAGE_KEYS,
  LOCALE_STORAGE_KEY,
  THEME_STORAGE_KEY,
  parseLocale,
  parseThemePreference,
  readDismissedDevelopmentGuides,
  readDevicePreferences,
  readFeedingIntervals,
  resolveInitialLocale,
  resolveTheme,
  saveLocale,
  saveDismissedDevelopmentGuides,
  saveFeedingInterval,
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

  it("resolves system theme without changing the saved preference", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  it("writes the new interval choices independently", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
    };
    expect(readFeedingIntervals(storage)).toEqual({ breastMilkMinutes: 150, formulaMinutes: 180 });
    saveFeedingInterval(storage, "breastMilkMinutes", 60);
    saveFeedingInterval(storage, "formulaMinutes", 480);
    for (const invalid of [30, 50, 75, 165, 475, 490, 530]) {
      expect(() => saveFeedingInterval(storage, "breastMilkMinutes", invalid)).toThrow(RangeError);
    }
    expect(readFeedingIntervals(storage)).toEqual({ breastMilkMinutes: 60, formulaMinutes: 480 });
    saveFeedingInterval(storage, "breastMilkMinutes", 470);
    expect(values.get(FEEDING_INTERVAL_STORAGE_KEYS.breastMilkMinutes)).toBe("470");
    expect(readFeedingIntervals(storage)).toEqual({ breastMilkMinutes: 470, formulaMinutes: 480 });
  });

  it("reads every previously selectable interval without rewriting it", () => {
    const write = () => { throw new Error("Reading must not rewrite settings"); };
    for (let oldValue = 30; oldValue <= 480; oldValue += 15) {
      const storage = { getItem: () => String(oldValue), setItem: write };
      expect(readFeedingIntervals(storage)).toEqual({ breastMilkMinutes: oldValue, formulaMinutes: oldValue });
    }
  });

  it.each([null, "30.0", "0x1e", "15", "50", "490", "495", "31", "corrupt"])("defaults only the invalid interval %s", (raw) => {
    expect(readFeedingIntervals({
      getItem: (key) => key === FEEDING_INTERVAL_STORAGE_KEYS.breastMilkMinutes ? raw : "165",
    })).toEqual({ breastMilkMinutes: 150, formulaMinutes: 165 });
  });

  it("defaults an unreadable interval and reports a write failure to the caller", () => {
    const failure = new Error("Storage unavailable");
    expect(readFeedingIntervals({
      getItem: (key) => {
        if (key === FEEDING_INTERVAL_STORAGE_KEYS.formulaMinutes) throw failure;
        return "45";
      },
    })).toEqual({ breastMilkMinutes: 45, formulaMinutes: 180 });
    expect(() => saveFeedingInterval({ setItem: () => { throw failure; } }, "formulaMinutes", 200)).toThrow(failure);
  });

  it("uses a saved locale first and otherwise follows a Japanese device", () => {
    expect(resolveInitialLocale("ko", ["ja-JP"])).toBe("ko");
    expect(resolveInitialLocale(null, ["ja-JP", "en-US"])).toBe("ja");
    expect(resolveInitialLocale(null, ["en-US"])).toBe("ko");
  });

  it("keeps today's dismissed development guides device-local, expiring, unique, and bounded", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    };

    saveDismissedDevelopmentGuides(storage, "2026-09-04", ["v1:guide-a", "v1:guide-a", ...Array.from({ length: 105 }, (_, index) => `v1:${index}`)]);

    expect(readDismissedDevelopmentGuides(storage, "2026-09-04")).toHaveLength(100);
    expect(readDismissedDevelopmentGuides(storage, "2026-09-05")).toEqual([]);
    values.set(DISMISSED_DEVELOPMENT_GUIDES_STORAGE_KEY, "not-json");
    expect(readDismissedDevelopmentGuides(storage, "2026-09-04")).toEqual([]);
  });
});
