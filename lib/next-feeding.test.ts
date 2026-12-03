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
  ] as const)("adds the default or selected interval for %s", (_label, detail, intervalMinutes, source) => {
    expect(nextFeedingEstimate(snapshot(detail), "baby", now)).toEqual({
      expectedAt: Date.parse(startedAt) + intervalMinutes * 60_000,
      intervalMinutes,
      source,
    });
    const customMinutes = source === "FORMULA" ? 165 : 45;
    expect(nextFeedingEstimate(snapshot(detail), "baby", now, { breastMilkMinutes: 45, formulaMinutes: 165 })).toEqual({
      expectedAt: Date.parse(startedAt) + customMinutes * 60_000,
      intervalMinutes: customMinutes,
      source,
    });
  });

  it("hides the estimate while breastfeeding is active or the latest bottle type is unknown", () => {
    const breast = { eventId: "feeding", method: "BREAST", milkType: null, offeredMl: null, consumedMl: null, amountKnown: false, durationSeconds: null } satisfies FeedingDetail;
    const intervals = { breastMilkMinutes: 45, formulaMinutes: 165 };
    const care = snapshot(breast);
    const nextBottle = { ...care.events[0], id: "next-bottle", occurredAt: "2026-09-08T04:00:00.000Z" };
    care.events.push(nextBottle);
    care.feedingDetails.push({ ...breast, eventId: nextBottle.id, method: "BOTTLE" });
    expect(nextFeedingEstimate(snapshot(breast, true), "baby", now, intervals)).toBeNull();
    expect(nextFeedingEstimate(care, "baby", now, intervals)).toBeNull();

    nextBottle.occurredAt = "2026-09-08T06:00:00.000Z";
    expect(nextFeedingEstimate(care, "baby", now, intervals)?.source).toBe("BREAST");
  });

  it("breaks equal start times by the same event id order as the push scheduler", () => {
    const breast = { eventId: "feeding", method: "BREAST", milkType: null, offeredMl: null, consumedMl: null, amountKnown: false, durationSeconds: null } satisfies FeedingDetail;
    const care = snapshot(breast);
    const formulaEvent = { ...care.events[0], id: "feeding-formula" };
    care.events.push(formulaEvent);
    care.feedingDetails.push({ ...breast, eventId: formulaEvent.id, method: "BOTTLE", milkType: "FORMULA" });
    expect(nextFeedingEstimate(care, "baby", now)?.source).toBe("FORMULA");
    care.events.reverse();
    expect(nextFeedingEstimate(care, "baby", now)?.source).toBe("FORMULA");
  });
});
