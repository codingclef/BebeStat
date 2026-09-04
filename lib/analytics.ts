import type { Baby, CareSnapshot } from "./domain";
import { findRecordingIncompleteRange } from "./recording-quality";
import { TOKYO_DAY_MS, tokyoDayStart } from "./time";

export type DataQuality = "USABLE" | "DEGRADED" | "UNKNOWN";
export type DataQualityReason = "PRE_APP_WINDOW" | "PENDING_SYNC" | "UNRESOLVED_CONFLICT" | "RECORDING_INCOMPLETE";

export type RecordedMetrics = {
  feedingCount: number;
  breastCount: number;
  bottleCount: number;
  bottleMl: number;
  unknownBottleCount: number;
  breastfeedingSeconds: number;
  feedingIntervalMedianMinutes: number | null;
  urineCount: number;
  stoolCount: number;
  sleepSeconds: number;
  temperatureMin: number | null;
  temperatureMax: number | null;
  latestWeightG: number | null;
  latestWeightAt: string | null;
  observationCount: number;
};

export type MetricComparison = {
  key: "feedingCount" | "urineCount" | "stoolCount" | "bottleMl" | "breastfeedingSeconds" | "sleepSeconds";
  current: number;
  baseline: number;
  sampleCount: number;
  absoluteChange: number;
  changePct: number | null;
  notable: boolean;
};

export type AnalysisResult = {
  metrics: RecordedMetrics;
  quality: DataQuality;
  qualityReasons: DataQualityReason[];
  comparisons: MetricComparison[];
  baselineSampleCount: number;
};

function overlapSeconds(start: string, end: string | null, from: number, to: number) {
  const left = Math.max(new Date(start).getTime(), from);
  const right = Math.min(end ? new Date(end).getTime() : to, to);
  return Math.max(0, Math.round((right - left) / 1000));
}

function median(values: number[]) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function calculateMetrics(snapshot: CareSnapshot, babyId: string, from: number, to: number): RecordedMetrics {
  const events = snapshot.events.filter((event) => event.babyId === babyId && !event.deletedAt);
  const inWindow = events.filter((event) => {
    const at = new Date(event.occurredAt).getTime();
    return at >= from && at < to;
  });
  const feedingMap = new Map(snapshot.feedingDetails.map((detail) => [detail.eventId, detail]));
  const diaperMap = new Map(snapshot.diaperDetails.map((detail) => [detail.eventId, detail]));
  const measurementMap = new Map(snapshot.measurementDetails.map((detail) => [detail.eventId, detail]));
  const observationsByEvent = snapshot.healthObservationItems.reduce((map, item) => map.set(item.eventId, [...(map.get(item.eventId) ?? []), item]), new Map<string, typeof snapshot.healthObservationItems>());
  const feedings = inWindow.filter((event) => event.eventType === "FEEDING");
  const feedingTimes = events.filter((event) => event.eventType === "FEEDING" && new Date(event.occurredAt).getTime() < to)
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const gaps = feedingTimes.flatMap((event, index) => {
    if (index === 0 || new Date(event.occurredAt).getTime() < from) return [];
    const value = (new Date(event.occurredAt).getTime() - new Date(feedingTimes[index - 1].occurredAt).getTime()) / 60000;
    return value >= 0 ? [value] : [];
  });
  const bottleDetails = feedings.map((event) => feedingMap.get(event.id)).filter((detail) => detail?.method === "BOTTLE");
  const temperatures = inWindow.map((event) => measurementMap.get(event.id)).filter((detail) => detail?.kind === "TEMPERATURE").map((detail) => detail!.value);
  const weights = events.filter((event) => event.eventType === "MEASUREMENT" && new Date(event.occurredAt).getTime() < to)
    .map((event) => ({ event, detail: measurementMap.get(event.id) })).filter((item) => item.detail?.kind === "WEIGHT").sort((a, b) => b.event.occurredAt.localeCompare(a.event.occurredAt));
  const breastfeedingSeconds = snapshot.feedingSegments.filter((segment) => {
    const event = events.find((candidate) => candidate.id === segment.eventId);
    return event && feedingMap.get(event.id)?.method === "BREAST";
  }).reduce((sum, segment) => sum + overlapSeconds(segment.startedAt, segment.endedAt, from, to), 0);
  const sleepSeconds = events.filter((event) => event.eventType === "SLEEP").reduce((sum, event) => sum + overlapSeconds(event.occurredAt, event.endedAt, from, to), 0);

  return {
    feedingCount: feedings.length,
    breastCount: feedings.filter((event) => feedingMap.get(event.id)?.method === "BREAST").length,
    bottleCount: bottleDetails.length,
    bottleMl: bottleDetails.reduce((sum, detail) => sum + (detail!.amountKnown ? detail!.consumedMl ?? 0 : 0), 0),
    unknownBottleCount: bottleDetails.filter((detail) => !detail!.amountKnown).length,
    breastfeedingSeconds,
    feedingIntervalMedianMinutes: gaps.length >= 3 ? median(gaps) : null,
    urineCount: inWindow.filter((event) => event.eventType === "DIAPER" && diaperMap.get(event.id)?.hasUrine).length,
    stoolCount: inWindow.filter((event) => event.eventType === "DIAPER" && diaperMap.get(event.id)?.hasStool).length,
    sleepSeconds,
    temperatureMin: temperatures.length ? Math.min(...temperatures) : null,
    temperatureMax: temperatures.length ? Math.max(...temperatures) : null,
    latestWeightG: weights[0]?.detail?.value ?? null,
    latestWeightAt: weights[0]?.event.occurredAt ?? null,
    observationCount: inWindow.reduce((sum, event) => sum + (observationsByEvent.get(event.id)?.filter((item) => item.code !== "RECORDING_INCOMPLETE").length ?? 0), 0),
  };
}

function windowQuality(snapshot: CareSnapshot, baby: Baby, from: number, to: number, includeTransportState = false): { quality: DataQuality; reasons: DataQualityReason[] } {
  const reasons: DataQualityReason[] = [];
  if (from < new Date(baby.createdAt).getTime()) return { quality: "UNKNOWN", reasons: ["PRE_APP_WINDOW"] };
  if (includeTransportState && snapshot.pendingCount > 0) reasons.push("PENDING_SYNC");
  if (includeTransportState && snapshot.conflictCount > 0) reasons.push("UNRESOLVED_CONFLICT");
  if (findRecordingIncompleteRange(snapshot, baby.id, from, to)) reasons.push("RECORDING_INCOMPLETE");
  return { quality: reasons.length ? "DEGRADED" : "USABLE", reasons };
}

const thresholds = {
  feedingCount: { outsideRange: 2, relative: 50 },
  urineCount: { outsideRange: 2, relative: 50 },
  stoolCount: { outsideRange: 2, relative: 50 },
  bottleMl: { outsideRange: 60, relative: 50 },
  breastfeedingSeconds: { outsideRange: 1800, relative: 50 },
  sleepSeconds: { outsideRange: Number.POSITIVE_INFINITY, relative: Number.POSITIVE_INFINITY },
} as const;

const NOTABLE_SAMPLE_COUNT = 5;

export function analyzeRecent24Hours(snapshot: CareSnapshot, baby: Baby, now = Date.now()): AnalysisResult {
  const from = now - TOKYO_DAY_MS;
  const samples = Array.from({ length: 5 }, (_, index) => {
    const to = from - index * TOKYO_DAY_MS;
    return { from: to - TOKYO_DAY_MS, to };
  });
  return analyzeWindow(snapshot, baby, from, now, samples);
}

export function analyzeTodaySoFar(snapshot: CareSnapshot, baby: Baby, now = Date.now()): AnalysisResult {
  const from = tokyoDayStart(now);
  const elapsed = Math.max(0, now - from);
  const samples = Array.from({ length: 5 }, (_, index) => {
    const start = from - (index + 1) * TOKYO_DAY_MS;
    return { from: start, to: start + elapsed };
  });
  return analyzeWindow(snapshot, baby, from, now, samples);
}

function analyzeWindow(
  snapshot: CareSnapshot,
  baby: Baby,
  from: number,
  to: number,
  sampleWindows: Array<{ from: number; to: number }>,
): AnalysisResult {
  const metrics = calculateMetrics(snapshot, baby.id, from, to);
  const currentQuality = windowQuality(snapshot, baby, from, to, true);
  const samples = sampleWindows.map((window) => ({
    metrics: calculateMetrics(snapshot, baby.id, window.from, window.to),
    ...windowQuality(snapshot, baby, window.from, window.to),
  })).filter((sample) => sample.quality === "USABLE");
  const keys = Object.keys(thresholds) as Array<keyof typeof thresholds>;
  const comparisons = keys.map((key): MetricComparison | null => {
    if (samples.length < 3) return null;
    const values = samples.map((sample) => sample.metrics[key]).filter((value): value is number => typeof value === "number");
    if (values.length < 3) return null;
    const baseline = median(values)!;
    const current = metrics[key] as number;
    const absoluteChange = current - baseline;
    const changePct = baseline === 0 ? null : (absoluteChange / baseline) * 100;
    const threshold = thresholds[key];
    const historicalMin = Math.min(...values);
    const historicalMax = Math.max(...values);
    const outsideRangeChange = current < historicalMin ? current - historicalMin : current > historicalMax ? current - historicalMax : 0;
    const notable = samples.length >= NOTABLE_SAMPLE_COUNT && currentQuality.quality === "USABLE" && Math.abs(outsideRangeChange) >= threshold.outsideRange && changePct !== null && Math.abs(changePct) >= threshold.relative
      && !(key === "bottleMl" && metrics.unknownBottleCount > 0);
    return { key, current, baseline, sampleCount: samples.length, absoluteChange, changePct, notable };
  }).filter((value): value is MetricComparison => Boolean(value));
  return { metrics, quality: currentQuality.quality, qualityReasons: currentQuality.reasons, comparisons, baselineSampleCount: samples.length };
}
