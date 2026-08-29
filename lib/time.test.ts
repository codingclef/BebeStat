import { describe, expect, it } from "vitest";
import { formatDateTimeLocalLabel, localDateKey, summaryCutoff, timelineDateLabel, tokyoDayStart } from "./time";

describe("summaryCutoff", () => {
  it("uses the exact rolling 24-hour boundary", () => {
    const now = new Date("2026-08-27T18:00:00+09:00").getTime();
    expect(summaryCutoff("LAST_24_HOURS", now)).toBe(now - 86_400_000);
  });

  it("uses midnight in the device timezone for today's summary", () => {
    const now = new Date("2026-08-27T18:00:00+09:00").getTime();
    const cutoff = new Date(summaryCutoff("TODAY", now));
    expect(cutoff.getFullYear()).toBe(new Date(now).getFullYear());
    expect(cutoff.getMonth()).toBe(new Date(now).getMonth());
    expect(cutoff.getDate()).toBe(new Date(now).getDate());
    expect([cutoff.getHours(), cutoff.getMinutes(), cutoff.getSeconds(), cutoff.getMilliseconds()]).toEqual([0, 0, 0, 0]);
  });
});

describe("timeline dates", () => {
  it("groups records by the device-local calendar date", () => {
    const now = new Date(2026, 7, 29, 1, 30).getTime();
    const yesterday = new Date(2026, 7, 28, 23, 50).toISOString();
    expect(localDateKey(yesterday)).toBe("2026-08-28");
    expect(timelineDateLabel(yesterday, now, "ko")).toBe("어제");
    expect(timelineDateLabel(yesterday, now, "ja")).toBe("昨日");
  });

  it("formats native datetime values without relying on browser-internal alignment", () => {
    expect(formatDateTimeLocalLabel("2026-08-29T02:42")).toBe("2026/08/29 02:42");
  });
});

describe("Tokyo calendar boundaries", () => {
  it("finds Tokyo midnight independently of the device timezone", () => {
    const value = Date.parse("2026-08-29T03:14:30.000Z");
    expect(new Date(tokyoDayStart(value)).toISOString()).toBe("2026-08-28T15:00:00.000Z");
  });
});
