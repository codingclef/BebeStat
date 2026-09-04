import { describe, expect, it } from "vitest";
import type { Baby, CareSnapshot } from "./domain";
import { analyzeRecent24Hours, analyzeTodaySoFar, calculateMetrics } from "./analytics";

const baby: Baby = { id: "baby", scopeId: "scope", displayName: "태하", birthDate: "2026-08-20", birthTime: null, birthTimezone: "Asia/Tokyo", version: 1, createdAt: "2026-08-20T00:00:00.000Z", updatedAt: "2026-08-20T00:00:00.000Z", archivedAt: null };
const empty: CareSnapshot = { babies: [baby], activeBabyId: baby.id, activeTimers: [], events: [], feedingDetails: [], feedingSegments: [], diaperDetails: [], measurementDetails: [], healthObservationItems: [], syncState: null, pendingCount: 0, blockedCount: 0, conflictCount: 0 };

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

  it("uses an exact rolling 24-hour window instead of a calendar day", () => {
    const now = Date.parse("2026-08-29T03:14:30.000Z");
    const snapshot: CareSnapshot = {
      ...empty,
      events: [
        { id: "inside", scopeId: "scope", babyId: "baby", eventType: "FEEDING", occurredAt: "2026-08-28T03:14:30.000Z", endedAt: null, note: null, version: 1, createdAt: "2026-08-28T03:14:30.000Z", updatedAt: "2026-08-28T03:14:30.000Z", deletedAt: null },
        { id: "outside", scopeId: "scope", babyId: "baby", eventType: "FEEDING", occurredAt: "2026-08-28T03:14:29.999Z", endedAt: null, note: null, version: 1, createdAt: "2026-08-28T03:14:29.999Z", updatedAt: "2026-08-28T03:14:29.999Z", deletedAt: null },
      ],
      feedingDetails: [
        { eventId: "inside", method: "BOTTLE", milkType: "FORMULA", consumedMl: 60, offeredMl: null, amountKnown: true, durationSeconds: null },
        { eventId: "outside", method: "BOTTLE", milkType: "FORMULA", consumedMl: 60, offeredMl: null, amountKnown: true, durationSeconds: null },
      ],
    };
    expect(analyzeRecent24Hours(snapshot, baby, now).metrics.feedingCount).toBe(1);
  });

  it("uses Tokyo midnight for today and excludes the prior calendar day", () => {
    const now = Date.parse("2026-08-29T03:00:00.000Z");
    const snapshot: CareSnapshot = {
      ...empty,
      events: [
        { id: "today", scopeId: "scope", babyId: "baby", eventType: "FEEDING", occurredAt: "2026-08-28T15:00:00.000Z", endedAt: null, note: null, version: 1, createdAt: "2026-08-28T15:00:00.000Z", updatedAt: "2026-08-28T15:00:00.000Z", deletedAt: null },
        { id: "yesterday", scopeId: "scope", babyId: "baby", eventType: "FEEDING", occurredAt: "2026-08-28T14:59:59.999Z", endedAt: null, note: null, version: 1, createdAt: "2026-08-28T14:59:59.999Z", updatedAt: "2026-08-28T14:59:59.999Z", deletedAt: null },
      ],
      feedingDetails: [
        { eventId: "today", method: "BOTTLE", milkType: "FORMULA", consumedMl: 60, offeredMl: null, amountKnown: true, durationSeconds: null },
        { eventId: "yesterday", method: "BOTTLE", milkType: "FORMULA", consumedMl: 60, offeredMl: null, amountKnown: true, durationSeconds: null },
      ],
    };
    expect(analyzeTodaySoFar(snapshot, baby, now).metrics.feedingCount).toBe(1);
  });

  it("degrades every comparison window that overlaps a fixed recording-incomplete period", () => {
    const now = Date.parse("2026-08-29T03:00:00.000Z");
    const snapshot: CareSnapshot = {
      ...empty,
      events: [{
        id: "missing-window",
        scopeId: "scope",
        babyId: "baby",
        eventType: "OBSERVATION",
        occurredAt: "2026-08-28T03:00:00.000Z",
        endedAt: "2026-08-29T03:00:00.000Z",
        note: null,
        version: 1,
        createdAt: "2026-08-29T03:00:00.000Z",
        updatedAt: "2026-08-29T03:00:00.000Z",
        deletedAt: null,
      }],
      healthObservationItems: [{ id: "missing-detail", eventId: "missing-window", code: "RECORDING_INCOMPLETE", value: "PRESENT" }],
    };

    const result = analyzeRecent24Hours(snapshot, baby, now);
    expect(result.quality).toBe("DEGRADED");
    expect(result.qualityReasons).toContain("RECORDING_INCOMPLETE");
    expect(result.metrics.observationCount).toBe(0);
  });

  it("compares urine and stool counts as separate diaper metrics", () => {
    const now = Date.parse("2026-08-29T12:00:00.000Z");
    const events: CareSnapshot["events"] = [];
    const diaperDetails: CareSnapshot["diaperDetails"] = [];
    const addDiaper = (id: string, hoursAgo: number, hasUrine: boolean, hasStool: boolean) => {
      const occurredAt = new Date(now - hoursAgo * 3_600_000).toISOString();
      events.push({ id, scopeId: "scope", babyId: baby.id, eventType: "DIAPER", occurredAt, endedAt: null, note: null, version: 1, createdAt: occurredAt, updatedAt: occurredAt, deletedAt: null });
      diaperDetails.push({ eventId: id, hasUrine, hasStool, urineAmount: null, stoolAmount: null, stoolColor: null, stoolConsistency: null });
    };

    addDiaper("current-urine", 1, true, false);
    addDiaper("current-stool", 2, false, true);
    addDiaper("current-both", 3, true, true);
    [25, 49, 73, 97, 121].forEach((hoursAgo, index) => addDiaper(`baseline-${index}`, hoursAgo, true, true));

    const result = analyzeRecent24Hours({ ...empty, events, diaperDetails }, baby, now);
    expect(result.baselineSampleCount).toBe(5);
    expect(result.comparisons.find((item) => item.key === "urineCount")).toMatchObject({ baseline: 1, current: 2 });
    expect(result.comparisons.find((item) => item.key === "stoolCount")).toMatchObject({ baseline: 1, current: 2 });
  });

  it("only marks a comparison when it clearly exceeds the full five-window range", () => {
    const now = Date.parse("2026-08-29T12:00:00.000Z");
    const snapshotWithFeedingCounts = (current: number, historical: number[]): CareSnapshot => {
      const events: CareSnapshot["events"] = [];
      const addFeedings = (count: number, windowIndex: number) => {
        const firstHoursAgo = windowIndex === 0 ? 1 : 25 + (windowIndex - 1) * 24;
        for (let index = 0; index < count; index += 1) {
          const occurredAt = new Date(now - (firstHoursAgo + index / 10) * 3_600_000).toISOString();
          events.push({ id: `${windowIndex}-${index}`, scopeId: "scope", babyId: baby.id, eventType: "FEEDING", occurredAt, endedAt: null, note: null, version: 1, createdAt: occurredAt, updatedAt: occurredAt, deletedAt: null });
        }
      };
      addFeedings(current, 0);
      historical.forEach((count, index) => addFeedings(count, index + 1));
      return { ...empty, events };
    };

    const ordinaryVariation = analyzeRecent24Hours(snapshotWithFeedingCounts(7, [4, 6, 4, 6, 4]), baby, now);
    const clearDifference = analyzeRecent24Hours(snapshotWithFeedingCounts(8, [4, 6, 4, 6, 4]), baby, now);

    expect(ordinaryVariation.comparisons.find((item) => item.key === "feedingCount")?.notable).toBe(false);
    expect(clearDifference.comparisons.find((item) => item.key === "feedingCount")?.notable).toBe(true);
  });
});
