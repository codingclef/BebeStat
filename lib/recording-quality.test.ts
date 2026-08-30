import { describe, expect, it } from "vitest";
import type { Baby, CareEvent, CareSnapshot, HealthObservationItem } from "./domain";
import { findRecordingIncompleteRange, recordingIncompleteRanges } from "./recording-quality";

const baby: Baby = { id: "baby", scopeId: "scope", displayName: "태하", birthDate: "2026-08-20", birthTime: null, birthTimezone: "Asia/Tokyo", version: 1, createdAt: "2026-08-20T00:00:00.000Z", updatedAt: "2026-08-20T00:00:00.000Z", archivedAt: null };

function snapshot(event: CareEvent, detail: HealthObservationItem): CareSnapshot {
  return { babies: [baby], activeBabyId: baby.id, activeTimers: [], events: [event], feedingDetails: [], feedingSegments: [], diaperDetails: [], measurementDetails: [], healthObservationItems: [detail], syncState: null, pendingCount: 0, blockedCount: 0, conflictCount: 0 };
}

function event(occurredAt: string, endedAt: string | null): CareEvent {
  return { id: "missing", scopeId: "scope", babyId: baby.id, eventType: "OBSERVATION", occurredAt, endedAt, note: null, version: 1, createdAt: endedAt ?? occurredAt, updatedAt: endedAt ?? occurredAt, deletedAt: null };
}

const detail: HealthObservationItem = { id: "detail", eventId: "missing", code: "RECORDING_INCOMPLETE", value: "PRESENT" };

describe("recording incomplete ranges", () => {
  it("uses the stored fixed start and end time", () => {
    const value = snapshot(event("2026-08-28T03:00:00.000Z", "2026-08-29T03:00:00.000Z"), detail);
    expect(recordingIncompleteRanges(value, baby.id)).toEqual([{ eventId: "missing", start: Date.parse("2026-08-28T03:00:00.000Z"), end: Date.parse("2026-08-29T03:00:00.000Z") }]);
  });

  it("interprets a legacy point marker as the preceding 24 hours", () => {
    const value = snapshot(event("2026-08-29T03:00:00.000Z", null), detail);
    expect(recordingIncompleteRanges(value, baby.id)[0]).toEqual({ eventId: "missing", start: Date.parse("2026-08-28T03:00:00.000Z"), end: Date.parse("2026-08-29T03:00:00.000Z") });
  });

  it("stops affecting the current rolling window after the fixed range ages out", () => {
    const value = snapshot(event("2026-08-28T03:00:00.000Z", "2026-08-29T03:00:00.000Z"), detail);
    expect(findRecordingIncompleteRange(value, baby.id, Date.parse("2026-08-28T15:00:00.000Z"), Date.parse("2026-08-29T15:00:00.000Z"))).not.toBeNull();
    expect(findRecordingIncompleteRange(value, baby.id, Date.parse("2026-08-29T03:00:00.000Z"), Date.parse("2026-08-30T03:00:00.000Z"))).toBeNull();
  });

  it("ignores a cancelled soft-deleted marker", () => {
    const cancelled = { ...event("2026-08-28T03:00:00.000Z", "2026-08-29T03:00:00.000Z"), deletedAt: "2026-08-29T04:00:00.000Z" };
    expect(recordingIncompleteRanges(snapshot(cancelled, detail), baby.id)).toEqual([]);
  });
});
