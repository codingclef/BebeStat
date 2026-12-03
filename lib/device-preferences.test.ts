import { describe, expect, it } from "vitest";
import {
  DISMISSED_DEVELOPMENT_GUIDES_STORAGE_KEY,
  FEEDING_INTERVAL_STORAGE_KEYS,
  LEGACY_FEEDING_INTERVAL_STORAGE_KEYS,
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
  saveThemePreference,
  updateFeedingInterval,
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

  it("writes the new interval choices independently", async () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
    };
    expect(readFeedingIntervals(storage)).toEqual({ breastMilkMinutes: 150, formulaMinutes: 180 });
    await updateFeedingInterval(storage, "breastMilkMinutes", () => 60);
    await updateFeedingInterval(storage, "formulaMinutes", () => 480);
    for (const invalid of [30, 50, 75, 165, 475, 490, 530]) {
      await updateFeedingInterval(storage, "breastMilkMinutes", () => invalid);
    }
    expect(readFeedingIntervals(storage)).toEqual({ breastMilkMinutes: 60, formulaMinutes: 480 });
    await updateFeedingInterval(storage, "breastMilkMinutes", () => 470);
    expect(values.get(FEEDING_INTERVAL_STORAGE_KEYS.breastMilkMinutes)).toBe("470");
    expect(readFeedingIntervals(storage)).toEqual({ breastMilkMinutes: 470, formulaMinutes: 480 });
  });

  it("reads every previously selectable interval without rewriting it", () => {
    const write = () => { throw new Error("Reading must not rewrite settings"); };
    for (let oldValue = 30; oldValue <= 480; oldValue += 15) {
      const storage = { getItem: (key: string) => Object.values(LEGACY_FEEDING_INTERVAL_STORAGE_KEYS).includes(key) ? String(oldValue) : null, setItem: write };
      expect(readFeedingIntervals(storage)).toEqual({ breastMilkMinutes: oldValue, formulaMinutes: oldValue });
    }
  });

  it("starts from the previous key and keeps it readable by already open releases", async () => {
    const oldKey = LEGACY_FEEDING_INTERVAL_STORAGE_KEYS.formulaMinutes;
    const values = new Map([[oldKey, "165"], [LEGACY_FEEDING_INTERVAL_STORAGE_KEYS.breastMilkMinutes, "200"]]);
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
    };
    expect(readFeedingIntervals(storage)).toEqual({ breastMilkMinutes: 200, formulaMinutes: 165 });
    await updateFeedingInterval(storage, "formulaMinutes", (minutes) => minutes + 35);
    expect(readFeedingIntervals(storage)).toEqual({ breastMilkMinutes: 200, formulaMinutes: 200 });
    expect(values.get(oldKey)).toBe("165");
    expect(values.size).toBe(3);
  });

  it.each([null, "30.0", "0x1e", "15", "50", "490", "495", "31", "corrupt"])("defaults only the invalid interval %s", (raw) => {
    expect(readFeedingIntervals({
      getItem: (key) => key === LEGACY_FEEDING_INTERVAL_STORAGE_KEYS.formulaMinutes ? "165" : raw,
    })).toEqual({ breastMilkMinutes: 150, formulaMinutes: 165 });
  });

  it("defaults an unreadable interval on display and reports storage failures when updating", async () => {
    const failure = new Error("Storage unavailable");
    expect(readFeedingIntervals({
      getItem: (key) => {
        if (key === FEEDING_INTERVAL_STORAGE_KEYS.formulaMinutes) throw failure;
        return key === LEGACY_FEEDING_INTERVAL_STORAGE_KEYS.breastMilkMinutes ? "45" : null;
      },
    })).toEqual({ breastMilkMinutes: 45, formulaMinutes: 180 });
    const setItem = () => { throw failure; };
    await expect(updateFeedingInterval({ getItem: () => null, setItem }, "formulaMinutes", () => 200)).rejects.toThrow(failure);
    await expect(updateFeedingInterval({ getItem: () => { throw failure; }, setItem: () => expect.unreachable() }, "formulaMinutes", () => 200)).rejects.toThrow(failure);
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
