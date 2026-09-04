import { describe, expect, it } from "vitest";
import {
  DISMISSED_DEVELOPMENT_GUIDES_STORAGE_KEY,
  LOCALE_STORAGE_KEY,
  THEME_STORAGE_KEY,
  parseLocale,
  parseThemePreference,
  readDismissedDevelopmentGuides,
  readDevicePreferences,
  resolveInitialLocale,
  resolveTheme,
  saveLocale,
  saveDismissedDevelopmentGuides,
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
