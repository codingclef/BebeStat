import { describe, expect, it } from "vitest";
import { garments, outfitAgeMonths, outfitFor, outfitModes, rainGear, readRoomTemperature, saveRoomTemperature } from "./outfits";

describe("outfit recommendations", () => {
  it("changes age groups on Tokyo calendar anniversaries, including month ends", () => {
    const months = (birth: string, now: string) => outfitAgeMonths(birth, Date.parse(now));
    expect(months("2025-12-05", "2026-12-04T14:59:59Z")).toBe(11);
    expect(months("2025-12-05", "2026-12-04T15:00:00Z")).toBe(12);
    expect(months("2026-01-31", "2026-02-27T15:00:00Z")).toBe(1);
    expect(months("2024-02-29", "2025-02-27T15:00:00Z")).toBe(12);
    expect(months("2023-12-05", "2026-12-04T15:00:00Z")).toBe(36);
    expect(months("2026-02-30", "2026-03-07T00:00:00Z")).toBeNull();
    expect(months("2026-12-06", "2026-12-05T00:00:00Z")).toBeNull();
  });

  it("uses each scene's fixed temperature bands with consistent whole-degree rounding", () => {
    for (const [mode, thresholds] of [
      ["home", [18, 21, 24, 27]], ["sleep", [18, 21, 24, 27]], ["out", [10, 16, 22, 28]],
    ] as const) {
      for (const threshold of thresholds) {
        expect(outfitFor(mode, 4, threshold - 0.51)).toEqual(outfitFor(mode, 4, threshold - 1));
        expect(outfitFor(mode, 4, threshold - 0.49)).toEqual(outfitFor(mode, 4, threshold));
        expect(outfitFor(mode, 4, threshold - 1)).not.toEqual(outfitFor(mode, 4, threshold));
      }
    }
    expect(outfitFor("out", 36, 18)).toBeNull();
  });

  it("covers the reference catalogue and the rain-specific preparations", () => {
    const referenceCatalogue = [
      "shortWrap", "longWrap", "bodyShort", "separate",
      "romper", "cover", "twoWay", "top", "pants",
      "swaddle", "gauzeBlanket", "cottonBlanket", "vest", "cardigan", "jacket", "padded", "cape",
      "pajama", "gauzeSleeper", "towelBlanket", "hat", "mittens", "gloves", "socks", "legWarmers", "coolingPad",
    ];
    const used = new Set<string>(rainGear);
    for (const mode of outfitModes) {
      for (const age of [0, 2, 5, 8, 18]) {
        for (const temperature of [6, 12, 17, 19, 22, 25, 31]) {
          outfitFor(mode, age, temperature)?.flat().forEach((item) => used.add(item));
        }
      }
    }
    expect(referenceCatalogue).toHaveLength(26);
    for (const item of referenceCatalogue) expect(used.has(item), item).toBe(true);
    expect([...used].every((item) => Object.hasOwn(garments, item))).toBe(true);
  });

  it("keeps loose covers, swaddles and outdoor gear out of infant sleep", () => {
    for (let age = 0; age < 12; age++) {
      for (const temp of [15, 18, 21, 24, 27]) {
        const outfit = outfitFor("sleep", age, temp)!;
        expect(outfit[3] ?? []).toEqual([]);
        const safeItems = [
          "shortWrap", "longWrap", "bodyShort", "bodyLong", "cover", "twoWay", "thickTwoWay",
          "pajama", "lightPajama", "thinSleeper", "gauzeSleeper", "terrySleeper", "fleeceSleeper",
        ];
        expect(outfit.flat().every((item) => safeItems.includes(item))).toBe(true);
      }
    }
    expect(outfitFor("sleep", 12, 22)?.[3]).toEqual(["towelBlanket"]);
    for (const age of [0, 2, 5, 8]) {
      expect(outfitFor("sleep", age, 40)?.flat()).toHaveLength(1);
      expect(outfitFor("sleep", age, 26)?.flat().length).toBeLessThanOrEqual(2);
    }
  });

  it("stores room and bedroom temperatures independently with storage validation", () => {
    const map = new Map<string, string>();
    const storage = { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => { map.set(key, value); } };
    saveRoomTemperature(storage, "home", 23);
    saveRoomTemperature(storage, "sleep", 18);
    expect(readRoomTemperature(storage, "home")).toBe(23);
    expect(readRoomTemperature(storage, "sleep")).toBe(18);
    expect(readRoomTemperature({ getItem: () => "999" }, "sleep")).toBeNull();
  });
});
