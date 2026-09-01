import { describe, expect, it } from "vitest";
import type { Baby, CareEvent, CareSnapshot } from "./domain";
import { getCareValidationIssues } from "./care-validation";

const now = Date.parse("2026-08-30T03:00:00.000Z");
const baby: Baby = {
  id: "baby-1",
  scopeId: "family-1",
  displayName: "태하",
  birthDate: "2026-08-20",
  birthTime: null,
  birthTimezone: "Asia/Tokyo",
  version: 1,
  createdAt: "2026-08-20T00:00:00.000Z",
  updatedAt: "2026-08-20T00:00:00.000Z",
  archivedAt: null,
};

function event(id: string, eventType: CareEvent["eventType"], patch: Partial<CareEvent> = {}): CareEvent {
  return {
    id,
    scopeId: "family-1",
    babyId: baby.id,
    eventType,
    occurredAt: "2026-08-30T01:00:00.000Z",
    endedAt: null,
    note: null,
    version: 1,
    createdAt: "2026-08-30T01:00:00.000Z",
    updatedAt: "2026-08-30T01:00:00.000Z",
    deletedAt: null,
    ...patch,
  };
}

function snapshot(patch: Partial<CareSnapshot>): CareSnapshot {
  return {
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
    ...patch,
  };
}

describe("care validation issues", () => {
  it("keeps valid records out of the review list", () => {
    const weight = event("weight", "MEASUREMENT");
    const bottle = event("bottle", "FEEDING");
    const diaper = event("diaper", "DIAPER");
    const sleep = event("sleep", "SLEEP", { endedAt: "2026-08-30T02:00:00.000Z" });
    const observation = event("observation", "OBSERVATION");
    const issues = getCareValidationIssues(snapshot({
      events: [weight, bottle, diaper, sleep, observation],
      feedingDetails: [{ eventId: bottle.id, method: "BOTTLE", milkType: "FORMULA", offeredMl: 70, consumedMl: 60, amountKnown: true, durationSeconds: null }],
      diaperDetails: [{ eventId: diaper.id, hasUrine: true, hasStool: false, urineAmount: null, stoolAmount: null, stoolColor: null, stoolConsistency: null }],
      measurementDetails: [{ eventId: weight.id, kind: "WEIGHT", value: 3_000, unit: "G", measuredAtFacility: false }],
      healthObservationItems: [{ id: "observation-detail", eventId: observation.id, code: "RASH", value: "PRESENT" }],
    }), now);

    expect(issues).toEqual([]);
  });

  it("explains the current invalid measurement value and allows repair", () => {
    const weight = event("weight", "MEASUREMENT");
    const issues = getCareValidationIssues(snapshot({
      events: [weight],
      measurementDetails: [{ eventId: weight.id, kind: "WEIGHT", value: 30_230_000, unit: "G", measuredAtFacility: false }],
    }), now);

    expect(issues).toEqual([expect.objectContaining({
      eventId: weight.id,
      code: "MEASUREMENT_VALUE_OUT_OF_RANGE",
      currentValue: { kind: "MEASUREMENT", value: 30_230_000, unit: "G" },
      repairable: true,
    })]);
  });

  it("lists invalid values across feeding, diaper, sleep, and observation", () => {
    const bottle = event("bottle", "FEEDING");
    const diaper = event("diaper", "DIAPER");
    const sleep = event("sleep", "SLEEP", { endedAt: "2026-08-29T23:00:00.000Z" });
    const observation = event("observation", "OBSERVATION");
    const issues = getCareValidationIssues(snapshot({
      events: [bottle, diaper, sleep, observation],
      feedingDetails: [{ eventId: bottle.id, method: "BOTTLE", milkType: "FORMULA", offeredMl: 60, consumedMl: -1, amountKnown: true, durationSeconds: null }],
      diaperDetails: [{ eventId: diaper.id, hasUrine: false, hasStool: false, urineAmount: null, stoolAmount: null, stoolColor: null, stoolConsistency: null }],
    }), now);

    expect(issues.map((item) => item.code).sort()).toEqual([
      "BOTTLE_AMOUNT_INVALID",
      "DIAPER_SELECTION_REQUIRED",
      "INVALID_INTERVAL",
      "OBSERVATION_DETAIL_REQUIRED",
    ].sort());
  });

  it("quarantines an invalid bottle duration without treating an omitted duration as invalid", () => {
    const bottle = event("bottle-duration", "FEEDING");
    const issues = getCareValidationIssues(snapshot({
      events: [bottle],
      feedingDetails: [{ eventId: bottle.id, method: "BOTTLE", milkType: "FORMULA", offeredMl: 60, consumedMl: 60, amountKnown: true, durationSeconds: 21_601 }],
    }), now);

    expect(issues).toEqual([expect.objectContaining({ code: "BOTTLE_DURATION_INVALID", repairable: true })]);
  });

  it("ignores invalid payloads after the record has been deleted", () => {
    const weight = event("weight", "MEASUREMENT", { deletedAt: "2026-08-30T02:00:00.000Z" });
    expect(getCareValidationIssues(snapshot({
      events: [weight],
      measurementDetails: [{ eventId: weight.id, kind: "WEIGHT", value: 30_230_000, unit: "G", measuredAtFacility: false }],
    }), now)).toEqual([]);
  });

  it("identifies a note that the server cannot represent", () => {
    const sleep = event("sleep-note", "SLEEP", { note: "가".repeat(2_001) });
    expect(getCareValidationIssues(snapshot({ events: [sleep] }), now)).toEqual([
      expect.objectContaining({ code: "NOTE_TOO_LONG", currentValue: { kind: "CHARACTER_COUNT", count: 2_001 }, repairable: true }),
    ]);
  });

  it("identifies duplicate breast segment sequences before the server unique constraint", () => {
    const breast = event("breast", "FEEDING", { endedAt: "2026-08-30T02:00:00.000Z" });
    expect(getCareValidationIssues(snapshot({
      events: [breast],
      feedingDetails: [{ eventId: breast.id, method: "BREAST", milkType: null, offeredMl: null, consumedMl: null, amountKnown: false, durationSeconds: null }],
      feedingSegments: [
        { id: "left", eventId: breast.id, side: "LEFT", startedAt: "2026-08-30T01:00:00.000Z", endedAt: "2026-08-30T01:05:00.000Z", sequence: 1 },
        { id: "right", eventId: breast.id, side: "RIGHT", startedAt: "2026-08-30T01:06:00.000Z", endedAt: "2026-08-30T01:10:00.000Z", sequence: 1 },
      ],
    }), now)).toEqual([expect.objectContaining({ code: "BREAST_SEGMENT_INVALID" })]);
  });
});
