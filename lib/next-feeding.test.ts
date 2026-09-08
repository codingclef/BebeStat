import { describe, expect, it } from "vitest";
import type { CareEvent, CareSnapshot, FeedingDetail } from "./domain";
import { nextFeedingEstimate } from "./next-feeding";

const startedAt = "2026-09-08T01:00:00.000Z";
const now = Date.parse("2026-09-08T05:00:00.000Z");

function snapshot(detail: FeedingDetail, active = false): Pick<CareSnapshot, "activeTimers" | "events" | "feedingDetails"> {
  const event: CareEvent = { id: "feeding", scopeId: "family", babyId: "baby", eventType: "FEEDING", occurredAt: startedAt, endedAt: null, note: null, version: 1, createdAt: startedAt, updatedAt: startedAt, deletedAt: null };
  return { events: [event], feedingDetails: [detail], activeTimers: active ? [{ eventId: event.id, babyId: event.babyId, activeSide: "LEFT", paused: false }] : [] };
}

describe("nextFeedingEstimate", () => {
  it.each([
    ["direct breast", { eventId: "feeding", method: "BREAST", milkType: null, offeredMl: null, consumedMl: null, amountKnown: false, durationSeconds: null } satisfies FeedingDetail, 150, "BREAST"],
    ["expressed breast milk", { eventId: "feeding", method: "BOTTLE", milkType: "EXPRESSED_BREAST_MILK", offeredMl: 80, consumedMl: 80, amountKnown: true, durationSeconds: null } satisfies FeedingDetail, 150, "EXPRESSED_BREAST_MILK"],
    ["formula", { eventId: "feeding", method: "BOTTLE", milkType: "FORMULA", offeredMl: 80, consumedMl: 80, amountKnown: true, durationSeconds: null } satisfies FeedingDetail, 180, "FORMULA"],
  ] as const)("adds the fixed interval for %s", (_label, detail, intervalMinutes, source) => {
    expect(nextFeedingEstimate(snapshot(detail), "baby", now)).toEqual({
      expectedAt: Date.parse(startedAt) + intervalMinutes * 60_000,
      intervalMinutes,
      source,
    });
  });

  it("hides the estimate while breastfeeding is active or the latest bottle type is unknown", () => {
    const breast = { eventId: "feeding", method: "BREAST", milkType: null, offeredMl: null, consumedMl: null, amountKnown: false, durationSeconds: null } satisfies FeedingDetail;
    const unknownBottle = { ...breast, method: "BOTTLE" as const };
    expect(nextFeedingEstimate(snapshot(breast, true), "baby", now)).toBeNull();
    expect(nextFeedingEstimate(snapshot(unknownBottle), "baby", now)).toBeNull();
  });
});
