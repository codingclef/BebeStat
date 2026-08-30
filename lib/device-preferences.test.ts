import { describe, expect, it } from "vitest";
import {
  LOCALE_STORAGE_KEY,
  THEME_STORAGE_KEY,
  parseLocale,
  parseThemePreference,
  readDevicePreferences,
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
});
