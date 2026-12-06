import { isExtraEventType, isExtraRecord, isSolidFoodNote } from "./extra-record";
import type {
  CareEvent,
  CareEventType,
  CareSnapshot,
  DiaperDetail,
  FeedingDetail,
  FeedingSegment,
  HealthObservationItem,
  MeasurementDetail,
} from "./domain";
import { isMeasurementValueValid } from "./measurement-validation";
import { isBottleFeedingDurationValid } from "./bottle-duration";
import { hasValidSleepKind } from "./sleep-kind";

export const MAX_FUTURE_EVENT_MS = 5 * 60_000;

export type CareValidationIssueCode =
  | "EXTRA_RECORD_INVALID"
  | "INVALID_OCCURRED_AT"
  | "FUTURE_OCCURRED_AT"
  | "INVALID_INTERVAL"
  | "NOTE_TOO_LONG"
  | "SLEEP_KIND_INVALID"
  | "FEEDING_DETAIL_REQUIRED"
  | "BOTTLE_AMOUNT_INVALID"
  | "BOTTLE_DURATION_INVALID"
  | "BREAST_SEGMENTS_REQUIRED"
  | "BREAST_SEGMENT_INVALID"
  | "DIAPER_DETAIL_REQUIRED"
  | "DIAPER_SELECTION_REQUIRED"
  | "MEASUREMENT_DETAIL_REQUIRED"
  | "MEASUREMENT_VALUE_OUT_OF_RANGE"
  | "OBSERVATION_DETAIL_REQUIRED";

export type CareEventBundle = {
  event: CareEvent;
  feeding: FeedingDetail | null;
  segments: FeedingSegment[];
  diaper: DiaperDetail | null;
  measurement: MeasurementDetail | null;
  observations: HealthObservationItem[];
};

export type CareValidationIssue = {
  eventId: string;
  babyId: string;
  eventType: CareEventType;
  occurredAt: string;
  code: CareValidationIssueCode;
  currentValue: CareValidationCurrentValue | null;
  repairable: boolean;
};

export type CareValidationCurrentValue =
  | { kind: "TEXT"; value: string }
  | { kind: "CHARACTER_COUNT"; count: number }
  | { kind: "INTERVAL"; startedAt: string; endedAt: string | null }
  | { kind: "BOTTLE"; milkType: FeedingDetail["milkType"]; amountKnown: boolean; consumedMl: number | null; offeredMl: number | null; durationSeconds: number | null }
  | { kind: "BREAST_SEGMENT"; sequence: number; startedAt: string; endedAt: string | null }
  | { kind: "DIAPER"; hasUrine: boolean; hasStool: boolean }
  | { kind: "MEASUREMENT"; value: number; unit: MeasurementDetail["unit"] };

function issue(bundle: CareEventBundle, code: CareValidationIssueCode, currentValue: CareValidationCurrentValue | null, repairable = true): CareValidationIssue {
  return {
    eventId: bundle.event.id,
    babyId: bundle.event.babyId,
    eventType: bundle.event.eventType,
    occurredAt: bundle.event.occurredAt,
    code,
    currentValue,
    repairable,
  };
}

function validBottleAmount(value: number | null) {
  return value === null || (Number.isFinite(value) && value >= 0 && value <= 9_999.9);
}

export function findCareValidationIssue(bundle: CareEventBundle, now = Date.now()): CareValidationIssue | null {
  const { event } = bundle;
  if (event.deletedAt) return null;
  if (!hasValidSleepKind(event)) return issue(bundle, "SLEEP_KIND_INVALID", null, event.eventType === "SLEEP");

  const occurredAt = Date.parse(event.occurredAt);
  if (!Number.isFinite(occurredAt)) return issue(bundle, "INVALID_OCCURRED_AT", { kind: "TEXT", value: event.occurredAt }, false);
  if (occurredAt > now + MAX_FUTURE_EVENT_MS) return issue(bundle, "FUTURE_OCCURRED_AT", { kind: "TEXT", value: event.occurredAt });

  if (event.endedAt) {
    const endedAt = Date.parse(event.endedAt);
    if (!Number.isFinite(endedAt) || endedAt < occurredAt) {
      return issue(bundle, "INVALID_INTERVAL", { kind: "INTERVAL", startedAt: event.occurredAt, endedAt: event.endedAt }, event.eventType !== "FEEDING" || Boolean(event.endedAt));
    }
  }

  if (event.note && event.note.length > 2_000) {
    return issue(bundle, "NOTE_TOO_LONG", { kind: "CHARACTER_COUNT", count: event.note.length });
  }
  if (event.eventType === "SOLID_FOOD" && !isSolidFoodNote(event.note)) {
    return issue(bundle, "EXTRA_RECORD_INVALID", null);
  }

  if (isExtraEventType(event.eventType) && (event.endedAt !== null || !isExtraRecord(event.extra, event.eventType))) {
    return issue(bundle, "EXTRA_RECORD_INVALID", null);
  }

  if (event.eventType === "FEEDING") {
    if (!bundle.feeding) return issue(bundle, "FEEDING_DETAIL_REQUIRED", null, false);
    if (bundle.feeding.method === "BOTTLE") {
      const invalidConsumed = bundle.feeding.amountKnown
        ? bundle.feeding.consumedMl === null || !validBottleAmount(bundle.feeding.consumedMl)
        : bundle.feeding.consumedMl !== null;
      if (invalidConsumed || !validBottleAmount(bundle.feeding.offeredMl) || !bundle.feeding.milkType) {
        return issue(bundle, "BOTTLE_AMOUNT_INVALID", {
          kind: "BOTTLE",
          milkType: bundle.feeding.milkType,
          amountKnown: bundle.feeding.amountKnown,
          consumedMl: bundle.feeding.consumedMl,
          offeredMl: bundle.feeding.offeredMl,
          durationSeconds: bundle.feeding.durationSeconds ?? null,
        });
      }
      if (!isBottleFeedingDurationValid(bundle.feeding.durationSeconds)) {
        return issue(bundle, "BOTTLE_DURATION_INVALID", {
          kind: "BOTTLE",
          milkType: bundle.feeding.milkType,
          amountKnown: bundle.feeding.amountKnown,
          consumedMl: bundle.feeding.consumedMl,
          offeredMl: bundle.feeding.offeredMl,
          durationSeconds: bundle.feeding.durationSeconds ?? null,
        });
      }
      return null;
    }

    if (bundle.segments.length === 0) return issue(bundle, "BREAST_SEGMENTS_REQUIRED", null, Boolean(event.endedAt));
    const ordered = [...bundle.segments].sort((left, right) => left.sequence - right.sequence);
    const openSegments = ordered.filter((segment) => !segment.endedAt);
    const invalidSegment = ordered.find((segment, index) => {
      const startedAt = Date.parse(segment.startedAt);
      const endedAt = segment.endedAt ? Date.parse(segment.endedAt) : null;
      const previous = ordered[index - 1];
      const previousEnd = previous?.endedAt ? Date.parse(previous.endedAt) : null;
      return !Number.isFinite(startedAt)
        || (endedAt !== null && (!Number.isFinite(endedAt) || endedAt < startedAt))
        || (previousEnd !== null && Number.isFinite(previousEnd) && startedAt < previousEnd)
        || segment.sequence < 1
        || (previous !== undefined && segment.sequence <= previous.sequence);
    });
    if (invalidSegment || openSegments.length > 1 || (event.endedAt !== null && openSegments.length > 0)) {
      const target = invalidSegment ?? openSegments[0];
      return issue(
        bundle,
        "BREAST_SEGMENT_INVALID",
        target ? { kind: "BREAST_SEGMENT", sequence: target.sequence, startedAt: target.startedAt, endedAt: target.endedAt } : null,
        Boolean(event.endedAt),
      );
    }
    return null;
  }

  if (event.eventType === "DIAPER") {
    if (!bundle.diaper) return issue(bundle, "DIAPER_DETAIL_REQUIRED", null);
    if (!bundle.diaper.hasUrine && !bundle.diaper.hasStool) {
      return issue(bundle, "DIAPER_SELECTION_REQUIRED", { kind: "DIAPER", hasUrine: false, hasStool: false });
    }
    return null;
  }

  if (event.eventType === "MEASUREMENT") {
    if (!bundle.measurement) return issue(bundle, "MEASUREMENT_DETAIL_REQUIRED", null, false);
    const expectedUnit = bundle.measurement.kind === "WEIGHT" ? "G" : "CELSIUS";
    if (bundle.measurement.unit !== expectedUnit || !isMeasurementValueValid(bundle.measurement.kind, bundle.measurement.value)) {
      return issue(bundle, "MEASUREMENT_VALUE_OUT_OF_RANGE", {
        kind: "MEASUREMENT",
        value: bundle.measurement.value,
        unit: bundle.measurement.unit,
      });
    }
    return null;
  }

  if (event.eventType === "OBSERVATION" && bundle.observations.length === 0) {
    return issue(bundle, "OBSERVATION_DETAIL_REQUIRED", null, false);
  }

  return null;
}

export function getCareValidationIssues(snapshot: Pick<CareSnapshot, "events" | "feedingDetails" | "feedingSegments" | "diaperDetails" | "measurementDetails" | "healthObservationItems" | "blockedExtraEventIds">, now = Date.now()) {
  const feeding = new Map(snapshot.feedingDetails.map((detail) => [detail.eventId, detail]));
  const diapers = new Map(snapshot.diaperDetails.map((detail) => [detail.eventId, detail]));
  const measurements = new Map(snapshot.measurementDetails.map((detail) => [detail.eventId, detail]));
  const segments = new Map<string, FeedingSegment[]>();
  const observations = new Map<string, HealthObservationItem[]>();

  for (const segment of snapshot.feedingSegments) {
    segments.set(segment.eventId, [...(segments.get(segment.eventId) ?? []), segment]);
  }
  for (const observation of snapshot.healthObservationItems) {
    observations.set(observation.eventId, [...(observations.get(observation.eventId) ?? []), observation]);
  }

  const blockedExtraEvents = new Set(snapshot.blockedExtraEventIds);
  return snapshot.events.flatMap((event): CareValidationIssue[] => {
    const bundle = {
      event,
      feeding: feeding.get(event.id) ?? null,
      segments: segments.get(event.id) ?? [],
      diaper: diapers.get(event.id) ?? null,
      measurement: measurements.get(event.id) ?? null,
      observations: observations.get(event.id) ?? [],
    };
    const found = findCareValidationIssue(bundle, now) ?? (blockedExtraEvents.has(event.id) && !event.deletedAt
      ? issue(bundle, "EXTRA_RECORD_INVALID", { kind: "TEXT", value: event.extra && "name" in event.extra ? event.extra.name
        : event.extra?.kind === "GROWTH" ? [event.extra.heightMm === null ? null : `${event.extra.heightMm / 10} cm`,
          event.extra.weightG === null ? null : `${event.extra.weightG / 1000} kg`].filter(Boolean).join(" · ") : "" })
      : null);
    return found ? [found] : [];
  }).sort((left, right) => right.occurredAt.localeCompare(left.occurredAt) || left.eventId.localeCompare(right.eventId));
}
