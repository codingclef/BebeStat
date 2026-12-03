import type { CareEvent, CareSnapshot } from "./domain";

export const RECORDING_INCOMPLETE_WINDOW_MS = 86_400_000;

export type RecordingIncompleteRange = {
  eventId: string;
  start: number;
  end: number;
};

export function recordingIncompleteEventRange(event: CareEvent): RecordingIncompleteRange | null {
  const occurredAt = new Date(event.occurredAt).getTime();
  if (!Number.isFinite(occurredAt)) return null;

  if (event.endedAt) {
    const endedAt = new Date(event.endedAt).getTime();
    if (Number.isFinite(endedAt) && endedAt > occurredAt) {
      return { eventId: event.id, start: occurredAt, end: endedAt };
    }
  }

  // v0.2 markers created before fixed ranges stored only the tap time.
  // Preserve their original meaning by treating them as the preceding 24 hours.
  return {
    eventId: event.id,
    start: occurredAt - RECORDING_INCOMPLETE_WINDOW_MS,
    end: occurredAt,
  };
}

export function recordingIncompleteRanges(snapshot: CareSnapshot, babyId: string): RecordingIncompleteRange[] {
  const incompleteEventIds = new Set(
    snapshot.healthObservationItems
      .filter((item) => item.code === "RECORDING_INCOMPLETE")
      .map((item) => item.eventId),
  );

  return snapshot.events
    .filter((event) => !event.deletedAt && event.babyId === babyId && event.eventType === "OBSERVATION" && incompleteEventIds.has(event.id))
    .map(recordingIncompleteEventRange)
    .filter((range): range is RecordingIncompleteRange => range !== null)
    .sort((left, right) => right.end - left.end);
}

export function rangesOverlap(leftStart: number, leftEnd: number, rightStart: number, rightEnd: number) {
  return leftStart < rightEnd && leftEnd > rightStart;
}

export function findRecordingIncompleteRange(
  snapshot: CareSnapshot,
  babyId: string,
  from: number,
  to: number,
): RecordingIncompleteRange | null {
  return recordingIncompleteRanges(snapshot, babyId)
    .find((range) => rangesOverlap(range.start, range.end, from, to)) ?? null;
}
