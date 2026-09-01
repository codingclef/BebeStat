import { describe, expect, it } from "vitest";
import { bottleDurationFromParts, bottleDurationParts, formatBottleFeedingDuration, isBottleFeedingDurationValid } from "./bottle-duration";

describe("bottle feeding duration", () => {
  it("treats an empty optional duration as null", () => {
    expect(bottleDurationFromParts("", "")).toEqual({ valid: true, value: null });
  });

  it("combines minute and second fields without requiring both", () => {
    expect(bottleDurationFromParts("12", "30")).toEqual({ valid: true, value: 750 });
    expect(bottleDurationFromParts("10", "")).toEqual({ valid: true, value: 600 });
    expect(bottleDurationFromParts("", "45")).toEqual({ valid: true, value: 45 });
    expect(bottleDurationParts(750)).toEqual({ minutes: "12", seconds: "30" });
  });

  it("rejects zero, invalid seconds, fractions, and durations over six hours", () => {
    expect(bottleDurationFromParts("0", "0").valid).toBe(false);
    expect(bottleDurationFromParts("1", "60").valid).toBe(false);
    expect(bottleDurationFromParts("1.5", "0").valid).toBe(false);
    expect(isBottleFeedingDurationValid(21_601)).toBe(false);
  });

  it("formats concise Korean and Japanese labels", () => {
    expect(formatBottleFeedingDuration(750, "ko")).toBe("12분 30초");
    expect(formatBottleFeedingDuration(600, "ja")).toBe("10分");
  });
});
