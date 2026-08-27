import { describe, expect, it } from "vitest";
import { summaryCutoff } from "./time";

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
