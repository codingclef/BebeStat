import { describe, expect, it } from "vitest";
import type { FeedingSegment } from "./domain";
import { breastFeedingLimitReachedAt, formatClock, formatDateTimeLocalLabel, formatSleepDuration, fromDateTimeLocal, localDateKey, summaryCutoff, timelineDateLabel, tokyoDayStart, toDateTimeLocal } from "./time";

describe("formatSleepDuration", () => {
  it.each([
    [0, "00:00", "00:00"],
    [119, "01:59", "01:59"],
    [3599.9, "59:59", "59:59"],
    [3600, "1시간 0분", "1時間0分"],
    [5760, "1시간 36분", "1時間36分"],
    [25 * 3600 + 60, "25시간 1분", "25時間1分"],
    [NaN, "—", "—"],
  ])("formats %s seconds in Korean and Japanese", (seconds, ko, ja) => {
    expect(formatSleepDuration(seconds, "ko")).toBe(ko);
    expect(formatSleepDuration(seconds, "ja")).toBe(ja);
  });
});

describe("breastFeedingLimitReachedAt", () => {
  const segments: FeedingSegment[] = [
    { id: "left", eventId: "feeding", sequence: 1, side: "LEFT", startedAt: "2026-08-25T00:00:00.250Z", endedAt: "2026-08-25T00:10:00.500Z" },
    { id: "right", eventId: "feeding", sequence: 2, side: "RIGHT", startedAt: "2026-08-25T00:20:00.000Z", endedAt: null },
  ];

  it("sums both sides without counting pauses or rounding away milliseconds", () => {
    expect(breastFeedingLimitReachedAt(segments, Date.parse("2026-08-25T00:39:59.749Z"))).toBeNull();
    expect(breastFeedingLimitReachedAt(segments, Date.parse("2026-08-25T00:39:59.750Z"))).toBe("2026-08-25T00:39:59.750Z");
    expect(breastFeedingLimitReachedAt([...segments].reverse(), Date.parse("2026-08-25T01:00:00.000Z"))).toBe("2026-08-25T00:39:59.750Z");
  });

  it("does not expire empty or paused timers below 30 minutes", () => {
    expect(breastFeedingLimitReachedAt([], Date.parse("2026-08-25T01:00:00.000Z"))).toBeNull();
    expect(breastFeedingLimitReachedAt(segments.slice(0, 1), Date.parse("2026-08-25T01:00:00.000Z"))).toBeNull();
  });
});

describe("summaryCutoff", () => {
  it("uses the exact rolling 24-hour boundary", () => {
    const now = new Date("2026-08-27T18:00:00+09:00").getTime();
    expect(summaryCutoff("LAST_24_HOURS", now)).toBe(now - 86_400_000);
  });

  it("uses Tokyo midnight for today's summary", () => {
    const now = new Date("2026-08-27T18:00:00+09:00").getTime();
    expect(new Date(summaryCutoff("TODAY", now)).toISOString()).toBe("2026-08-26T15:00:00.000Z");
  });
});

describe("timeline dates", () => {
  it("groups records by the Tokyo family calendar date", () => {
    const now = Date.parse("2026-08-28T16:30:00.000Z");
    const yesterday = "2026-08-28T14:50:00.000Z";
    expect(localDateKey(yesterday)).toBe("2026-08-28");
    expect(timelineDateLabel(yesterday, now, "ko")).toBe("어제");
    expect(timelineDateLabel(yesterday, now, "ja")).toBe("昨日");
  });

  it("formats native datetime values without relying on browser-internal alignment", () => {
    expect(formatDateTimeLocalLabel("2026-08-29T02:42")).toBe("2026/08/29 02:42");
    expect(toDateTimeLocal("2026-08-28T17:42:00.000Z")).toBe("2026-08-29T02:42");
    expect(fromDateTimeLocal("2026-08-29T02:42")).toBe("2026-08-28T17:42:00.000Z");
    expect(formatClock("2026-08-28T17:42:00.000Z", "ja")).toBe("02:42");
  });
});

describe("Tokyo calendar boundaries", () => {
  it("finds Tokyo midnight independently of the device timezone", () => {
    const value = Date.parse("2026-08-29T03:14:30.000Z");
    expect(new Date(tokyoDayStart(value)).toISOString()).toBe("2026-08-28T15:00:00.000Z");
  });
});
