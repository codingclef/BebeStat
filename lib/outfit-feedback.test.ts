import { describe, expect, test } from "vitest";
import {
  adjustOutfit, adjustmentContext, clearOutfitFeedback, outfitFeedbackKey, outfitResponseToday, outfitSuggestion, readOutfitFeedback,
  saveOutfitResponse, type OutfitFeedback,
} from "./outfit-feedback";
import { outfitFor } from "./outfits";
import { TOKYO_DAY_MS, tokyoDayStart } from "./time";

const first = Date.parse("2026-12-05T23:59:00+09:00");
const homeContext = adjustmentContext("home", 5, 22)!;

describe("outfit feedback", () => {
  test("uses three different Tokyo dates and only the same age, room conditions, and scene", () => {
    const second = first + 120_000;
    const third = second + TOKYO_DAY_MS;
    let feedback = saveOutfitResponse({}, "home", first, homeContext, "hot");
    feedback = saveOutfitResponse(feedback, "home", first, homeContext, "hot");
    feedback = saveOutfitResponse(feedback, "home", second, homeContext, "hot");
    feedback = saveOutfitResponse(feedback, "sleep", third, homeContext, "hot");
    expect(outfitSuggestion(feedback.home, homeContext, third)).toBeUndefined();
    feedback = saveOutfitResponse(feedback, "home", third, null, "hot");
    expect(outfitSuggestion(feedback.home, homeContext, third)).toBeUndefined();
    feedback = saveOutfitResponse(feedback, "home", third, homeContext, "hot");
    expect(outfitSuggestion(feedback.home, homeContext, third)).toBe("lighter");
    expect(outfitSuggestion(feedback.home, adjustmentContext("home", 7, 22), third)).toBeUndefined();
    expect(outfitSuggestion(feedback.home, adjustmentContext("home", 5, 19), third)).toBeUndefined();
    expect(outfitSuggestion(feedback.home, homeContext, first + 7 * TOKYO_DAY_MS)).toBeUndefined();
    feedback = saveOutfitResponse(feedback, "home", third, homeContext, "okay");
    expect(outfitResponseToday(feedback.home, third)).toBe("okay");
    expect(outfitSuggestion(feedback.home, homeContext, third)).toBeUndefined();
  });

  test("caps usable observations at five and rejects malformed storage without blocking the base outfit", () => {
    let feedback: OutfitFeedback = {};
    for (let day = 0; day < 6; day++) feedback = saveOutfitResponse(feedback, "home", first + day * TOKYO_DAY_MS, homeContext, day < 3 ? "cold" : "okay");
    const now = first + 5 * TOKYO_DAY_MS;
    expect(feedback.home?.recent).toHaveLength(5);
    expect(outfitSuggestion(feedback.home, homeContext, now)).toBeUndefined();
    const key = outfitFeedbackKey("family", "child");
    expect(readOutfitFeedback({ getItem: () => "broken" }, key, now)).toEqual({});
    const invalid = { home: { recent: [null, { day: tokyoDayStart(now) + TOKYO_DAY_MS, context: homeContext, response: "hot" }], adjustment: { context: 99, direction: "lighter" } } };
    expect(readOutfitFeedback({ getItem: () => JSON.stringify(invalid) }, key, now)).toEqual({});
  });

  test("changes one garment in eligible conditions and protects bedding and weather accessories", () => {
    expect(adjustmentContext("home", 2, 22)).toBeNull();
    expect(adjustmentContext("home", 16, 28)).toBeNull();
    expect(adjustmentContext("out", 5, 6)).toBeNull();
    expect(adjustmentContext("sleep", 11, 22)).toBeNull();
    expect(adjustmentContext("sleep", 12, 24)).toBeNull();
    const outdoor = outfitFor("out", 5, 18)!;
    expect(adjustOutfit(outdoor, "out", "lighter")).toEqual([outdoor[0], outdoor[1], ["vest"], outdoor[3]]);
    expect(adjustOutfit(outfitFor("out", 5, 30)!, "out", "lighter")).toBeUndefined();
    const indoors = outfitFor("home", 5, 22)!;
    expect(adjustOutfit(indoors, "home", "warmer")).toEqual([["bodyLong"], ...indoors.slice(1)]);
    const sleep = outfitFor("sleep", 12, 22)!;
    expect(adjustOutfit(sleep, "sleep", "warmer")).toEqual([sleep[0], ["thickPajama"], sleep[2], sleep[3]]);
  });

  test("purges all child feedback in just the signed-out family", () => {
    const store = new Map([
      [outfitFeedbackKey("family", "child"), "{}"], [outfitFeedbackKey("family", "other-child"), "{}"],
      [outfitFeedbackKey("family-other", "child"), "{}"], ["haruwa-outfit-home-temperature-v1", "22"],
    ]);
    clearOutfitFeedback({ get length() { return store.size; }, key: (index) => [...store.keys()][index] ?? null,
      removeItem: (key) => { store.delete(key); } }, "family");
    expect([...store.keys()]).toEqual([outfitFeedbackKey("family-other", "child"), "haruwa-outfit-home-temperature-v1"]);
  });
});
