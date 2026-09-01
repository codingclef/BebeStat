import { describe, expect, it } from "vitest";
import type { Baby, CareEvent, CareSnapshot } from "./domain";
import { createAnalysisVisualization, createWeightScale, getInvalidWeightRecords, getWeightRecords } from "./analysis-visualization";

const baby: Baby = {
  id: "baby",
  scopeId: "scope",
  displayName: "태하",
  birthDate: "2026-08-20",
  birthTime: null,
  birthTimezone: "Asia/Tokyo",
  version: 1,
  createdAt: "2026-08-20T00:00:00.000Z",
  updatedAt: "2026-08-20T00:00:00.000Z",
  archivedAt: null,
};

const empty: CareSnapshot = {
  babies: [baby],
  activeBabyId: baby.id,
  activeTimers: [],
  events: [],
  feedingDetails: [],
  feedingSegments: [],
  diaperDetails: [],
  measurementDetails: [],
  healthObservationItems: [],
  syncState: null,
  pendingCount: 0,
  blockedCount: 0,
  conflictCount: 0,
};

function event(id: string, eventType: CareEvent["eventType"], occurredAt: string, endedAt: string | null = null): CareEvent {
  return { id, scopeId: "scope", babyId: baby.id, eventType, occurredAt, endedAt, note: null, version: 1, createdAt: occurredAt, updatedAt: endedAt ?? occurredAt, deletedAt: null };
}

describe("analysis visualization", () => {
  it("keeps the today axis at a full Tokyo day while limiting metrics to now", () => {
    const now = Date.parse("2026-08-29T03:00:00.000Z");
    const snapshot: CareSnapshot = {
      ...empty,
      events: [event("past", "FEEDING", "2026-08-28T16:00:00.000Z"), event("future", "FEEDING", "2026-08-29T04:00:00.000Z")],
      feedingDetails: [
        { eventId: "past", method: "BOTTLE", milkType: "FORMULA", consumedMl: 50, offeredMl: null, amountKnown: true, durationSeconds: null },
        { eventId: "future", method: "BOTTLE", milkType: "FORMULA", consumedMl: 50, offeredMl: null, amountKnown: true, durationSeconds: null },
      ],
    };
    const result = createAnalysisVisualization(snapshot, baby, "TODAY", now);
    expect(new Date(result.axisFrom).toISOString()).toBe("2026-08-28T15:00:00.000Z");
    expect(result.axisTo - result.axisFrom).toBe(86_400_000);
    expect(result.metrics.feedingCount).toBe(1);
    expect(result.feedingMarks.map((mark) => mark.eventId)).toEqual(["past"]);
    expect(result.feedingMarks[0]).toMatchObject({ method: "BOTTLE", milkType: "FORMULA" });
  });

  it("clips a sleep interval that crosses the selected boundary", () => {
    const now = Date.parse("2026-08-29T03:00:00.000Z");
    const snapshot: CareSnapshot = {
      ...empty,
      events: [event("sleep", "SLEEP", "2026-08-28T14:30:00.000Z", "2026-08-28T16:30:00.000Z")],
    };
    const result = createAnalysisVisualization(snapshot, baby, "TODAY", now);
    expect(result.sleepBands).toEqual([{ eventId: "sleep", start: Date.parse("2026-08-28T15:00:00.000Z"), end: Date.parse("2026-08-28T16:30:00.000Z"), ongoing: false }]);
    expect(result.metrics.sleepSeconds).toBe(5_400);
  });

  it("builds seven Tokyo calendar buckets and keeps today in progress", () => {
    const now = Date.parse("2026-08-29T03:00:00.000Z");
    const result = createAnalysisVisualization(empty, baby, "SEVEN_DAYS", now);
    expect(result.days).toHaveLength(7);
    expect(result.days.at(-1)?.isToday).toBe(true);
    expect(result.days.at(-1)?.end).toBe(now);
    expect(result.days.at(-1)?.usableForComparison).toBe(false);
    expect(result.days.every((day, index) => index === 0 || day.start - result.days[index - 1].start === 86_400_000)).toBe(true);
  });

  it("does not dim the current day when the app was first used today", () => {
    const now = Date.parse("2026-08-29T03:00:00.000Z");
    const newBaby = { ...baby, createdAt: "2026-08-29T02:00:00.000Z" };
    const result = createAnalysisVisualization({ ...empty, babies: [newBaby] }, newBaby, "SEVEN_DAYS", now);
    expect(result.days.at(-1)).toMatchObject({ isToday: true, isPreApp: false, isAppStartDay: false });
    expect(result.days.at(-1)?.usableForComparison).toBe(false);
  });
});

describe("weight visualization", () => {
  it("keeps valid past weight records ordered and ignores deleted or future rows", () => {
    const now = Date.parse("2026-08-29T03:00:00.000Z");
    const deleted = { ...event("deleted", "MEASUREMENT", "2026-08-27T03:00:00.000Z"), deletedAt: "2026-08-28T00:00:00.000Z" };
    const snapshot: CareSnapshot = {
      ...empty,
      events: [event("new", "MEASUREMENT", "2026-08-28T03:00:00.000Z"), event("old", "MEASUREMENT", "2026-08-26T03:00:00.000Z"), deleted, event("future", "MEASUREMENT", "2026-08-30T03:00:00.000Z")],
      measurementDetails: [
        { eventId: "new", kind: "WEIGHT", value: 3_600, unit: "G", measuredAtFacility: true },
        { eventId: "old", kind: "WEIGHT", value: 3_300, unit: "G", measuredAtFacility: false },
        { eventId: "deleted", kind: "WEIGHT", value: 3_400, unit: "G", measuredAtFacility: false },
        { eventId: "future", kind: "WEIGHT", value: 3_700, unit: "G", measuredAtFacility: false },
      ],
    };
    expect(getWeightRecords(snapshot, baby.id, now).map((record) => record.eventId)).toEqual(["old", "new"]);
  });

  it("uses at least a 500g vertical span for small changes", () => {
    const scale = createWeightScale([
      { eventId: "a", occurredAt: "2026-08-20T00:00:00.000Z", timestamp: 1, valueG: 3_300, measuredAtFacility: false, note: null },
      { eventId: "b", occurredAt: "2026-08-21T00:00:00.000Z", timestamp: 2, valueG: 3_360, measuredAtFacility: false, note: null },
    ]);
    expect(scale).not.toBeNull();
    expect(scale!.max - scale!.min).toBeGreaterThanOrEqual(500);
    expect(scale!.ticks).toContain(3_300);
  });

  it("keeps an out-of-range local weight out of the chart and exposes it for repair", () => {
    const now = Date.parse("2026-08-29T03:00:00.000Z");
    const snapshot: CareSnapshot = {
      ...empty,
      events: [event("valid", "MEASUREMENT", "2026-08-28T01:00:00.000Z"), event("invalid", "MEASUREMENT", "2026-08-28T02:00:00.000Z")],
      measurementDetails: [
        { eventId: "valid", kind: "WEIGHT", value: 3_300, unit: "G", measuredAtFacility: false },
        { eventId: "invalid", kind: "WEIGHT", value: 30_230_000, unit: "G", measuredAtFacility: true },
      ],
    };
    expect(getWeightRecords(snapshot, baby.id, now).map((record) => record.eventId)).toEqual(["valid"]);
    expect(getInvalidWeightRecords(snapshot, baby.id, now).map((record) => record.eventId)).toEqual(["invalid"]);
  });

  it("always bounds the number of vertical ticks even for a corrupt span", () => {
    const scale = createWeightScale([
      { eventId: "a", occurredAt: "2026-08-20T00:00:00.000Z", timestamp: 1, valueG: 3_300, measuredAtFacility: false, note: null },
      { eventId: "b", occurredAt: "2026-08-21T00:00:00.000Z", timestamp: 2, valueG: 30_230_000, measuredAtFacility: false, note: null },
    ]);
    expect(scale).not.toBeNull();
    expect(scale!.ticks.length).toBeLessThanOrEqual(8);
  });
});
