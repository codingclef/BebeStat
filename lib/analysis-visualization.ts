import type { Baby, CareSnapshot, FeedingMethod, MilkType } from "./domain";
import { calculateMetrics, type RecordedMetrics } from "./analytics";
import { isMeasurementValueValid } from "./measurement-validation";
import { findRecordingIncompleteRange } from "./recording-quality";
import { TOKYO_DAY_MS, tokyoDayStart } from "./time";

export type AnalysisRange = "TODAY" | "LAST_24_HOURS" | "SEVEN_DAYS";

export type FlowFeedingMark = {
  eventId: string;
  at: number;
  method: FeedingMethod;
  milkType: MilkType | null;
};

export type FlowDiaperMark = {
  eventId: string;
  at: number;
  hasUrine: boolean;
  hasStool: boolean;
};

export type FlowSleepBand = {
  eventId: string;
  start: number;
  end: number;
  ongoing: boolean;
};

export type AnalysisDay = {
  key: string;
  start: number;
  end: number;
  metrics: RecordedMetrics;
  isToday: boolean;
  isIncomplete: boolean;
  isPreApp: boolean;
  isAppStartDay: boolean;
  usableForComparison: boolean;
};

export type AnalysisVisualization = {
  range: AnalysisRange;
  from: number;
  to: number;
  axisFrom: number;
  axisTo: number;
  metrics: RecordedMetrics;
  feedingMarks: FlowFeedingMark[];
  diaperMarks: FlowDiaperMark[];
  sleepBands: FlowSleepBand[];
  days: AnalysisDay[];
};

export type WeightRecord = {
  eventId: string;
  occurredAt: string;
  timestamp: number;
  valueG: number;
  measuredAtFacility: boolean;
  note: string | null;
};

export type WeightScale = {
  min: number;
  max: number;
  step: number;
  ticks: number[];
};

function dayKey(timestamp: number) {
  const shifted = new Date(timestamp + 9 * 3_600_000);
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}-${String(shifted.getUTCDate()).padStart(2, "0")}`;
}

function rangeWindow(range: AnalysisRange, now: number) {
  if (range === "TODAY") {
    const from = tokyoDayStart(now);
    return { from, to: now, axisFrom: from, axisTo: from + TOKYO_DAY_MS };
  }
  if (range === "LAST_24_HOURS") {
    return { from: now - TOKYO_DAY_MS, to: now, axisFrom: now - TOKYO_DAY_MS, axisTo: now };
  }
  const from = tokyoDayStart(now) - 6 * TOKYO_DAY_MS;
  return { from, to: now, axisFrom: from, axisTo: tokyoDayStart(now) + TOKYO_DAY_MS };
}

export function createAnalysisVisualization(
  snapshot: CareSnapshot,
  baby: Baby,
  range: AnalysisRange,
  now = Date.now(),
): AnalysisVisualization {
  const window = rangeWindow(range, now);
  const liveEvents = snapshot.events.filter((event) => event.babyId === baby.id && !event.deletedAt);
  const feedingByEvent = new Map(snapshot.feedingDetails.map((detail) => [detail.eventId, detail]));
  const diaperByEvent = new Map(snapshot.diaperDetails.map((detail) => [detail.eventId, detail]));

  const pointEvents = liveEvents.filter((event) => {
    const at = Date.parse(event.occurredAt);
    return at >= window.from && at < window.to;
  });

  const feedingMarks = pointEvents.flatMap((event): FlowFeedingMark[] => {
    if (event.eventType !== "FEEDING") return [];
    const detail = feedingByEvent.get(event.id);
    if (!detail) return [];
    return [{ eventId: event.id, at: Date.parse(event.occurredAt), method: detail.method, milkType: detail.milkType }];
  });

  const diaperMarks = pointEvents.flatMap((event): FlowDiaperMark[] => {
    if (event.eventType !== "DIAPER") return [];
    const detail = diaperByEvent.get(event.id);
    if (!detail) return [];
    return [{ eventId: event.id, at: Date.parse(event.occurredAt), hasUrine: detail.hasUrine, hasStool: detail.hasStool }];
  });

  const sleepBands = liveEvents.flatMap((event): FlowSleepBand[] => {
    if (event.eventType !== "SLEEP") return [];
    const start = Math.max(Date.parse(event.occurredAt), window.from);
    const rawEnd = event.endedAt ? Date.parse(event.endedAt) : now;
    const end = Math.min(rawEnd, window.to);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return [];
    return [{ eventId: event.id, start, end, ongoing: !event.endedAt }];
  });

  const currentDay = tokyoDayStart(now);
  const days = range === "SEVEN_DAYS" ? Array.from({ length: 7 }, (_, index): AnalysisDay => {
    const start = window.from + index * TOKYO_DAY_MS;
    const isToday = start === currentDay;
    const end = isToday ? now : start + TOKYO_DAY_MS;
    const isIncomplete = Boolean(findRecordingIncompleteRange(snapshot, baby.id, start, end));
    const createdAt = Date.parse(baby.createdAt);
    const isPreApp = end <= createdAt;
    const isAppStartDay = !isToday && start < createdAt && end > createdAt;
    return {
      key: dayKey(start),
      start,
      end,
      metrics: calculateMetrics(snapshot, baby.id, start, end),
      isToday,
      isIncomplete,
      isPreApp,
      isAppStartDay,
      usableForComparison: !isToday && !isIncomplete && !isPreApp && !isAppStartDay,
    };
  }) : [];

  return {
    range,
    ...window,
    metrics: calculateMetrics(snapshot, baby.id, window.from, window.to),
    feedingMarks,
    diaperMarks,
    sleepBands,
    days,
  };
}

function collectWeightRecords(snapshot: CareSnapshot, babyId: string, now = Date.now()): WeightRecord[] {
  const measurements = new Map(snapshot.measurementDetails.map((detail) => [detail.eventId, detail]));
  return snapshot.events.flatMap((event): WeightRecord[] => {
    if (event.babyId !== babyId || event.deletedAt || event.eventType !== "MEASUREMENT") return [];
    const timestamp = Date.parse(event.occurredAt);
    const detail = measurements.get(event.id);
    // The screen clock updates once per second, while a freshly saved local event
    // carries a millisecond timestamp. Allow only a tiny render-clock tolerance so
    // a new weight does not briefly disappear without admitting future records.
    if (!detail || detail.kind !== "WEIGHT" || !Number.isFinite(timestamp) || timestamp > now + 5_000) return [];
    return [{
      eventId: event.id,
      occurredAt: event.occurredAt,
      timestamp,
      valueG: detail.value,
      measuredAtFacility: Boolean(detail.measuredAtFacility),
      note: event.note,
    }];
  }).sort((left, right) => left.timestamp - right.timestamp || left.eventId.localeCompare(right.eventId));
}

export function getWeightRecords(snapshot: CareSnapshot, babyId: string, now = Date.now()): WeightRecord[] {
  return collectWeightRecords(snapshot, babyId, now).filter((record) => isMeasurementValueValid("WEIGHT", record.valueG));
}

export function getInvalidWeightRecords(snapshot: CareSnapshot, babyId: string, now = Date.now()): WeightRecord[] {
  return collectWeightRecords(snapshot, babyId, now).filter((record) => !isMeasurementValueValid("WEIGHT", record.valueG));
}

export function createWeightScale(records: WeightRecord[]): WeightScale | null {
  if (records.length === 0) return null;
  const values = records.map((record) => record.valueG);
  const valueMin = Math.min(...values);
  const valueMax = Math.max(...values);
  const paddedSpan = Math.max(500, valueMax - valueMin + 200);
  const roughStep = paddedSpan / 5;
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const normalizedStep = roughStep / magnitude;
  const step = (normalizedStep <= 1 ? 1 : normalizedStep <= 2 ? 2 : normalizedStep <= 5 ? 5 : 10) * magnitude;
  const center = (valueMin + valueMax) / 2;
  let min = Math.floor((center - paddedSpan / 2) / step) * step;
  let max = Math.ceil((center + paddedSpan / 2) / step) * step;
  min = Math.max(0, min);
  if (max - min < 500) max = min + 500;
  if (max < valueMax + step) max = Math.ceil((valueMax + step) / step) * step;
  if (min > valueMin - step) min = Math.max(0, Math.floor((valueMin - step) / step) * step);
  const ticks: number[] = [];
  for (let value = min; value <= max; value += step) ticks.push(value);
  return { min, max, step, ticks: ticks.reverse() };
}
