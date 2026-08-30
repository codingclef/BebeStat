import { describe, expect, it } from "vitest";
import { formatClock, formatDateTimeLocalLabel, fromDateTimeLocal, localDateKey, summaryCutoff, timelineDateLabel, tokyoDayStart, toDateTimeLocal } from "./time";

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
