import { describe, expect, it } from "vitest";
import type { Baby, CareSnapshot } from "./domain";
import { analyzeRecent24Hours, calculateMetrics } from "./analytics";

const baby: Baby = { id: "baby", scopeId: "scope", displayName: "태하", birthDate: "2026-08-20", birthTime: null, birthTimezone: "Asia/Tokyo", version: 1, createdAt: "2026-08-20T00:00:00.000Z", updatedAt: "2026-08-20T00:00:00.000Z", archivedAt: null };
const empty: CareSnapshot = { babies: [baby], activeBabyId: baby.id, activeTimers: [], events: [], feedingDetails: [], feedingSegments: [], diaperDetails: [], measurementDetails: [], healthObservationItems: [], syncState: null, pendingCount: 0, conflictCount: 0 };

describe("v0.2 analytics", () => {
  it("clips sleep intervals to the requested window and keeps raw measurements", () => {
    const snapshot: CareSnapshot = {
      ...empty,
      events: [
        { id: "sleep", scopeId: "scope", babyId: "baby", eventType: "SLEEP", occurredAt: "2026-08-27T23:30:00.000Z", endedAt: "2026-08-28T01:30:00.000Z", note: null, version: 1, createdAt: "2026-08-27T23:30:00.000Z", updatedAt: "2026-08-28T01:30:00.000Z", deletedAt: null },
        { id: "temp", scopeId: "scope", babyId: "baby", eventType: "MEASUREMENT", occurredAt: "2026-08-28T00:30:00.000Z", endedAt: null, note: null, version: 1, createdAt: "2026-08-28T00:30:00.000Z", updatedAt: "2026-08-28T00:30:00.000Z", deletedAt: null },
      ],
      measurementDetails: [{ eventId: "temp", kind: "TEMPERATURE", value: 36.8, unit: "CELSIUS", measuredAtFacility: false }],
    };
    const metrics = calculateMetrics(snapshot, "baby", Date.parse("2026-08-28T00:00:00.000Z"), Date.parse("2026-08-28T01:00:00.000Z"));
    expect(metrics.sleepSeconds).toBe(3600);
    expect(metrics.temperatureMin).toBe(36.8);
  });

  it("does not claim a baseline before three usable historical windows", () => {
    const result = analyzeRecent24Hours(empty, baby, Date.parse("2026-08-21T12:00:00.000Z"));
    expect(result.baselineSampleCount).toBeLessThan(3);
    expect(result.comparisons).toHaveLength(0);
  });
});
