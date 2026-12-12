import { expect, it } from "vitest";
import { completedSleepEndTimes } from "./last-wake";

it("sorts recorded sleep by end time, including a same-time completion", () => {
  const sleep = {
    eventType: "SLEEP" as const,
    occurredAt: "2026-12-04T00:10:00+09:00",
    endedAt: "2026-12-04T00:40:00+09:00",
    deletedAt: null,
  };
  const overnight = { ...sleep, occurredAt: "2026-12-03T23:15:00+09:00", endedAt: "2026-12-04T01:00:00+09:00" };
  const immediate = { ...sleep, occurredAt: "2026-12-04T00:15:00+09:00", endedAt: "2026-12-04T00:15:00+09:00" };

  expect(completedSleepEndTimes([immediate, sleep, overnight])).toEqual([
    Date.parse(overnight.endedAt), Date.parse(sleep.endedAt), Date.parse(immediate.endedAt),
  ]);
  expect(completedSleepEndTimes([
    { ...sleep, eventType: "FEEDING" },
    { ...sleep, deletedAt: sleep.endedAt },
    { ...sleep, endedAt: null },
    { ...sleep, endedAt: "invalid" },
    { ...sleep, occurredAt: "invalid" },
    { ...sleep, occurredAt: overnight.endedAt },
  ])).toEqual([]);
});
