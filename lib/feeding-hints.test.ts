import { describe, expect, it } from "vitest";
import type { CareEvent, FeedingDetail, FeedingSegment } from "./domain";
import { DEFAULT_BOTTLE_PRESETS, dynamicBottlePresets, lastCompletedBreastSide } from "./feeding-hints";

const NOW = Date.parse("2026-12-22T06:30:00.000Z");

function makeEvent(id: string, occurredAt: string, endedAt: string | null = null, babyId = "baby-1"): CareEvent {
  return {
    id,
    scopeId: "local-family",
    babyId,
    eventType: "FEEDING",
    occurredAt,
    endedAt,
    note: null,
    createdBy: null,
    updatedBy: null,
    version: 1,
    createdAt: occurredAt,
    updatedAt: occurredAt,
    deletedAt: null,
  };
}

describe("dynamicBottlePresets", () => {
  it("falls back to default presets when no recent bottle records exist", () => {
    expect(dynamicBottlePresets([], [], "baby-1", NOW)).toEqual({
      amounts: [...DEFAULT_BOTTLE_PRESETS],
      isDynamic: false,
    });
  });

  it("picks frequent recent amounts and fills remaining slots from defaults sorted ascending", () => {
    const events = [
      makeEvent("e1", "2026-12-22T02:00:00.000Z"),
      makeEvent("e2", "2026-12-21T23:00:00.000Z"),
      makeEvent("e3", "2026-12-21T19:00:00.000Z"),
      makeEvent("e4", "2026-12-21T15:00:00.000Z"),
      // Older than 7 days — ignored
      makeEvent("e5", "2026-12-10T15:00:00.000Z"),
    ];
    const details: FeedingDetail[] = [
      { eventId: "e1", method: "BOTTLE", milkType: "FORMULA", offeredMl: null, consumedMl: 160, amountKnown: true, durationSeconds: null },
      { eventId: "e2", method: "BOTTLE", milkType: "FORMULA", offeredMl: null, consumedMl: 180, amountKnown: true, durationSeconds: null },
      { eventId: "e3", method: "BOTTLE", milkType: "FORMULA", offeredMl: null, consumedMl: 160, amountKnown: true, durationSeconds: null },
      { eventId: "e4", method: "BOTTLE", milkType: "FORMULA", offeredMl: null, consumedMl: 150, amountKnown: true, durationSeconds: null },
      { eventId: "e5", method: "BOTTLE", milkType: "FORMULA", offeredMl: null, consumedMl: 220, amountKnown: true, durationSeconds: null },
    ];

    expect(dynamicBottlePresets(events, details, "baby-1", NOW)).toEqual({
      amounts: [40, 150, 160, 180],
      isDynamic: true,
    });
  });

  it("ignores unknown, zero, deleted, and other-baby bottle records", () => {
    const events = [
      makeEvent("e1", "2026-12-22T02:00:00.000Z"),
      makeEvent("e2", "2026-12-22T03:00:00.000Z"),
      { ...makeEvent("e3", "2026-12-22T04:00:00.000Z"), deletedAt: "2026-12-22T04:10:00.000Z" },
      makeEvent("e4", "2026-12-22T05:00:00.000Z", null, "baby-2"),
    ];
    const details: FeedingDetail[] = [
      { eventId: "e1", method: "BOTTLE", milkType: "FORMULA", offeredMl: null, consumedMl: null, amountKnown: false, durationSeconds: null },
      { eventId: "e2", method: "BOTTLE", milkType: "FORMULA", offeredMl: null, consumedMl: 0, amountKnown: true, durationSeconds: null },
      { eventId: "e3", method: "BOTTLE", milkType: "FORMULA", offeredMl: null, consumedMl: 200, amountKnown: true, durationSeconds: null },
      { eventId: "e4", method: "BOTTLE", milkType: "FORMULA", offeredMl: null, consumedMl: 190, amountKnown: true, durationSeconds: null },
    ];

    expect(dynamicBottlePresets(events, details, "baby-1", NOW)).toEqual({
      amounts: [...DEFAULT_BOTTLE_PRESETS],
      isDynamic: false,
    });
  });
});

describe("lastCompletedBreastSide", () => {
  it("returns null when no completed breastfeeding exists", () => {
    const open = makeEvent("e1", "2026-12-22T04:00:00.000Z", null);
    const details: FeedingDetail[] = [
      { eventId: "e1", method: "BREAST", milkType: null, offeredMl: null, consumedMl: null, amountKnown: false, durationSeconds: null },
    ];
    const segments: FeedingSegment[] = [
      { id: "s1", eventId: "e1", side: "LEFT", startedAt: "2026-12-22T04:00:00.000Z", endedAt: null, sequence: 1 },
    ];
    expect(lastCompletedBreastSide([open], details, segments, "baby-1")).toBeNull();
  });

  it("picks the last segment of the most recently ended breastfeeding and recommends the opposite side", () => {
    const earlier = makeEvent("e1", "2026-12-22T01:00:00.000Z", "2026-12-22T01:15:00.000Z");
    const later = makeEvent("e2", "2026-12-22T04:05:00.000Z", "2026-12-22T04:20:00.000Z");
    const details: FeedingDetail[] = [
      { eventId: "e1", method: "BREAST", milkType: null, offeredMl: null, consumedMl: null, amountKnown: false, durationSeconds: null },
      { eventId: "e2", method: "BREAST", milkType: null, offeredMl: null, consumedMl: null, amountKnown: false, durationSeconds: null },
    ];
    const segments: FeedingSegment[] = [
      { id: "s1", eventId: "e1", side: "LEFT", startedAt: "2026-12-22T01:00:00.000Z", endedAt: "2026-12-22T01:15:00.000Z", sequence: 1 },
      { id: "s3", eventId: "e2", side: "RIGHT", startedAt: "2026-12-22T04:12:00.000Z", endedAt: "2026-12-22T04:20:00.000Z", sequence: 2 },
      { id: "s2", eventId: "e2", side: "LEFT", startedAt: "2026-12-22T04:05:00.000Z", endedAt: "2026-12-22T04:12:00.000Z", sequence: 1 },
    ];

    expect(lastCompletedBreastSide([earlier, later], details, segments, "baby-1")).toEqual({
      side: "RIGHT",
      nextSide: "LEFT",
      endedAt: "2026-12-22T04:20:00.000Z",
    });
  });
});
