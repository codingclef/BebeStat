import type { Baby, CareEvent, CareSnapshot, FeedingDetail, FeedingMethod, MilkType, SleepKind } from "./domain";
import { calculateMetrics, type RecordedMetrics } from "./analytics";
import { isMeasurementValueValid } from "./measurement-validation";
import { rangesOverlap, recordingIncompleteRanges } from "./recording-quality";
import { localDateKey, TOKYO_DAY_MS, tokyoDayStart } from "./time";
import { completedSleepKind } from "./sleep-kind";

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
  kind: SleepKind | null;
};

type TimelineSleepBand = FlowSleepBand & {
  originalStart: number;
  originalEnd: number | null;
  hasOverlap: boolean;
  duplicateIndex: number | null;
};

type ClassifiedSleep = { napSeconds: number; nightSeconds: number; napCount: number };
type DailySleep = ClassifiedSleep & {
  records: FlowSleepBand[];
  seconds: number;
  hasOverlap: boolean;
  hasConflict: boolean;
  hasIncomplete: boolean;
};

type WeeklyFeeding = {
  eventId: string;
  at: number;
  detail: FeedingDetail | undefined;
  ongoing: boolean;
  gap: { from: number; seconds: number; issue: "incomplete" | "empty-day" | null } | null;
};

type SupplementMark = { eventId: string; at: number; name: string };
export type SolidFoodMark = SupplementMark & { note: string | null };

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
  sleep: DailySleep | null;
  sleepBands: FlowSleepBand[];
  feedings: WeeklyFeeding[];
  urineMarks: FlowDiaperMark[];
  stoolMarks: FlowDiaperMark[];
  solidFoodMarks: SolidFoodMark[];
  supplementMarks: SupplementMark[];
  incompleteRanges: { start: number; end: number }[];
};

export type WeeklyAverages = {
  sleep: { seconds: number; count: number } | null;
  awake: { seconds: number; count: number } | null;
  feeding: { seconds: number; count: number } | null;
  classifiedSleep: (ClassifiedSleep & { count: number }) | null;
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
  solidFoodMarks: SolidFoodMark[];
  sleepBands: TimelineSleepBand[];
  days: AnalysisDay[];
  weeklyAverages: WeeklyAverages | null;
};

export type WeightRecord = {
  eventId: string;
  occurredAt: string;
  timestamp: number;
  valueG: number;
  measuredAtFacility: boolean;
  note: string | null;
};

export type HeightRecord = {
  eventId: string;
  occurredAt: string;
  timestamp: number;
  valueMm: number;
  note: string | null;
};

export type WeightScale = {
  min: number;
  max: number;
  step: number;
  ticks: number[];
};

export function analysisWeekStart(now: number, weeksBack: number) {
  return tokyoDayStart(now) - (6 + weeksBack * 7) * TOKYO_DAY_MS;
}

function rangeWindow(range: AnalysisRange, now: number, weeksBack: number) {
  if (range === "TODAY") {
    const from = tokyoDayStart(now);
    return { from, to: now, axisFrom: from, axisTo: from + TOKYO_DAY_MS };
  }
  if (range === "LAST_24_HOURS") {
    return { from: now - TOKYO_DAY_MS, to: now, axisFrom: now - TOKYO_DAY_MS, axisTo: now };
  }
  const from = analysisWeekStart(now, weeksBack);
  const axisTo = from + 7 * TOKYO_DAY_MS;
  return { from, to: Math.min(now, axisTo), axisFrom: from, axisTo };
}

function clipRange<T extends { start: number; end: number }>(range: T, from: number, to: number): T[] {
  const start = Math.max(range.start, from);
  const end = Math.min(range.end, to);
  return end > start ? [{ ...range, start, end }] : [];
}

function timelineSleepBands(records: FlowSleepBand[], originalEnds: Map<string, number | null>, from: number, to: number): TimelineSleepBand[] {
  const bands = records.flatMap((record) => clipRange({
    ...record, originalStart: record.start, originalEnd: originalEnds.get(record.eventId) ?? null,
  }, from, to));
  // The list can distinguish original times down to the displayed second.
  const intervalKey = ({ originalStart, originalEnd }: typeof bands[number]) =>
    `${Math.floor(originalStart / 1000)}:${originalEnd === null ? "" : Math.floor(originalEnd / 1000)}`;
  const counts = new Map<string, number>();
  for (const band of bands) {
    const key = intervalKey(band);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  const ordinals = new Map<string, number>();
  let previousEnd = -Infinity;
  return bands.map((band, index) => {
    const hasOverlap = band.start < previousEnd || (bands[index + 1]?.start ?? Infinity) < band.end;
    previousEnd = Math.max(previousEnd, band.end);
    const key = intervalKey(band);
    const duplicateIndex = (counts.get(key) ?? 0) > 1 ? (ordinals.get(key) ?? 0) + 1 : null;
    if (duplicateIndex !== null) ordinals.set(key, duplicateIndex);
    return { ...band, hasOverlap, duplicateIndex };
  });
}

function sampleAverage(samples: number[]) {
  if (!samples.length) return null;
  return { seconds: samples.reduce((total, value) => total + value, 0) / samples.length, count: samples.length };
}

function sleepByDay(sleepRecords: FlowSleepBand[], from: number, today: number, crossesIncomplete: (start: number, end: number) => boolean) {
  const totals = new Map<number, DailySleep>();
  const getDay = (day: number) => {
    const existing = totals.get(day);
    if (existing) return existing;
    const sleep: DailySleep = { records: [], seconds: 0, napSeconds: 0, nightSeconds: 0, napCount: 0, hasOverlap: false, hasConflict: false, hasIncomplete: false };
    totals.set(day, sleep);
    return sleep;
  };
  const groups: Array<{ start: number; end: number; kind: SleepKind | null; firstDay: number; days: number[] }> = [];
  for (const record of sleepRecords) {
    const { kind, start, end, ongoing } = record;
    if (!kind) {
      if (ongoing) getDay(today).records.push(record);
      continue;
    }
    const day = tokyoDayStart(kind === "NIGHT" ? end : start);
    if (day >= from) getDay(day).records.push(record);
    if (end === start) continue;
    const previous = groups.at(-1);
    if (previous && start < previous.end) {
      previous.end = Math.max(previous.end, end);
      if (previous.kind !== kind) previous.kind = null;
      if (!previous.days.includes(day)) previous.days.push(day);
    } else {
      groups.push({ kind, start, end, firstDay: day, days: [day] });
    }
  }

  for (const { kind, start, end, firstDay, days } of groups) {
    const owner = kind === "NIGHT" ? tokyoDayStart(end) : firstDay;
    if (owner >= from) {
      const total = getDay(owner);
      const seconds = (end - start) / 1000;
      total.seconds += seconds;
      if (kind === "NAP") {
        total.napSeconds += seconds;
        total.napCount++;
      }
      if (kind === "NIGHT") total.nightSeconds += seconds;
      total.hasIncomplete ||= crossesIncomplete(start, end);
    }
    for (const day of days) {
      if (day < from) continue;
      const sleep = getDay(day);
      sleep.hasConflict ||= kind === null;
      sleep.hasOverlap ||= days.length > 1;
    }
  }
  return totals;
}

function createWeek(
  snapshot: CareSnapshot,
  baby: Baby,
  from: number,
  now: number,
  events: CareEvent[],
  feedingByEvent: Map<string, FeedingDetail>,
  sleepRecords: FlowSleepBand[],
  diaperMarks: FlowDiaperMark[],
  solidFoodMarks: SolidFoodMark[],
) {
  const supplements = events.flatMap((event) => event.eventType === "SUPPLEMENT" && event.extra?.kind === "SUPPLEMENT"
    ? [{ eventId: event.id, at: Date.parse(event.occurredAt), name: event.extra.name }] : [])
    .sort((left, right) => left.at - right.at);
  const incomplete = recordingIncompleteRanges(snapshot, baby.id);
  const crossesIncomplete = (start: number, end: number) =>
    incomplete.some((range) => rangesOverlap(range.start, range.end, start, end));
  const starts = events.flatMap((event) => {
    if (event.eventType !== "FEEDING") return [];
    const at = Date.parse(event.occurredAt);
    return Number.isFinite(at) && at < now ? [{ event, at }] : [];
  }).sort((left, right) => left.at - right.at || left.event.id.localeCompare(right.event.id));
  const feedings = starts.flatMap(({ event, at }, index): WeeklyFeeding[] => {
    if (at < from) return [];
    const previous = starts[index - 1]?.at;
    const detail = feedingByEvent.get(event.id);
    const issue = previous === undefined || previous === at ? null
      : crossesIncomplete(previous, at) ? "incomplete"
      : tokyoDayStart(at) - tokyoDayStart(previous) >= 2 * TOKYO_DAY_MS ? "empty-day" : null;
    return [{
      eventId: event.id,
      at,
      detail,
      ongoing: detail?.method === "BREAST" && !event.endedAt,
      gap: previous === undefined ? null : { from: previous, seconds: (at - previous) / 1000, issue },
    }];
  });

  const visibleSleep = sleepRecords.filter((record) => record.end >= from && record.end > record.start);
  const mergedSleep: Array<{ start: number; end: number; ongoing: boolean }> = [];
  for (const { start, end, ongoing } of visibleSleep) {
    const previous = mergedSleep.at(-1);
    if (previous && start <= previous.end) {
      previous.end = Math.max(previous.end, end);
      previous.ongoing ||= ongoing;
    } else {
      mergedSleep.push({ start, end, ongoing });
    }
  }

  const currentDay = tokyoDayStart(now);
  const sortedDiapers = diaperMarks.toSorted(comparePointMarks);
  const createdAt = Date.parse(baby.createdAt);
  const sleepSamples: number[] = [];
  const dailySleep = sleepByDay(sleepRecords, from, currentDay, crossesIncomplete);
  const classifiedSamples: ClassifiedSleep[] = [];
  let totalSleepSeconds = 0;
  const days = Array.from({ length: 7 }, (_, index): AnalysisDay => {
    const start = from + index * TOKYO_DAY_MS;
    const isToday = start === currentDay;
    const end = isToday ? now : start + TOKYO_DAY_MS;
    const incompleteRanges = incomplete.flatMap((range) => clipRange(range, start, end));
    const isPreApp = end <= createdAt;
    const isAppStartDay = !isToday && start < createdAt && end > createdAt;
    const usableForComparison = !isToday && !incompleteRanges.length && !isPreApp && !isAppStartDay;
    const sleep = mergedSleep.flatMap((range) => clipRange(range, start, end));
    const sleepBands = visibleSleep.flatMap((band) => clipRange(band, start, end));
    const sleepSeconds = sleep.reduce((total, band) => total + (band.end - band.start) / 1000, 0);
    totalSleepSeconds += sleepSeconds;
    const recordedSleep = dailySleep.get(start) ?? null;
    if (usableForComparison && recordedSleep && recordedSleep.seconds > 0 && !recordedSleep.hasIncomplete) {
      sleepSamples.push(recordedSleep.seconds);
      if (!recordedSleep.hasConflict) classifiedSamples.push(recordedSleep);
    }
    const dayDiapers = sortedDiapers.filter((mark) => mark.at >= start && mark.at < end);
    return {
      key: localDateKey(start), start, end, isToday, isIncomplete: incompleteRanges.length > 0, isPreApp, isAppStartDay, usableForComparison,
      metrics: { ...calculateMetrics(snapshot, baby.id, start, end), sleepSeconds },
      sleep: recordedSleep,
      sleepBands,
      feedings: feedings.filter((feeding) => feeding.at >= start && feeding.at < end),
      urineMarks: dayDiapers.filter((mark) => mark.hasUrine),
      stoolMarks: dayDiapers.filter((mark) => mark.hasStool),
      solidFoodMarks: solidFoodMarks.filter((mark) => mark.at >= start && mark.at < end),
      supplementMarks: supplements.filter((mark) => mark.at >= start && mark.at < end),
      incompleteRanges,
    };
  });

  const eligible = (at: number) => days[Math.floor((at - from) / TOKYO_DAY_MS)]?.usableForComparison;
  const awakeSamples = mergedSleep.flatMap((sleep, index) => {
    const previous = mergedSleep[index - 1];
    if (!previous || previous.ongoing || !eligible(previous.end) || !eligible(sleep.start)) return [];
    // Adjacent merged sleep periods contain no recorded sleep between them.
    const dayStart = tokyoDayStart(previous.end);
    const firstWholeDay = previous.end === dayStart ? dayStart : dayStart + TOKYO_DAY_MS;
    if (firstWholeDay + TOKYO_DAY_MS <= sleep.start || crossesIncomplete(previous.end, sleep.start)) return [];
    return [(sleep.start - previous.end) / 1000];
  });
  const feedingSamples = feedings.flatMap(({ at, gap }) =>
    gap && !gap.issue && gap.seconds > 0 && eligible(gap.from) && eligible(at) ? [gap.seconds] : []);
  const classifiedCount = classifiedSamples.length;
  const averages: WeeklyAverages = {
    sleep: sampleAverage(sleepSamples), awake: sampleAverage(awakeSamples), feeding: sampleAverage(feedingSamples),
    classifiedSleep: classifiedCount ? {
      napSeconds: classifiedSamples.reduce((sum, item) => sum + item.napSeconds, 0) / classifiedCount,
      nightSeconds: classifiedSamples.reduce((sum, item) => sum + item.nightSeconds, 0) / classifiedCount,
      napCount: classifiedSamples.reduce((sum, item) => sum + item.napCount, 0),
      count: classifiedCount,
    } : null,
  };
  return { days, averages, totalSleepSeconds };
}

type PointMark = { eventId: string; at: number };
function comparePointMarks(a: PointMark, b: PointMark) {
  return a.at - b.at || a.eventId.localeCompare(b.eventId);
}

export function weeklyPointLayout(day: Pick<AnalysisDay, "start" | "urineMarks" | "stoolMarks" | "solidFoodMarks" | "supplementMarks">) {
  // The chart is 24rem high. A marker occupies 0.875rem, with inset endpoints.
  const markerHeight = 0.875;
  const position = (at: number) => Math.max(markerHeight / 2, Math.min(24 - markerHeight / 2, (at - day.start) / TOKYO_DAY_MS * 24));
  const overlaps = (a: number, b: number) => Math.abs(position(a) - position(b)) < markerHeight;
  const clusters: SupplementMark[][] = [];
  for (const mark of day.supplementMarks) {
    const last = clusters.at(-1);
    if (last && overlaps(last.at(-1)!.at, mark.at)) last.push(mark);
    else clusters.push([mark]);
  }
  const pairedStoolIds: string[] = [];
  const pills = clusters.map((cluster) => {
    let anchor = cluster[0];
    let closest = Infinity;
    for (const mark of cluster) {
      for (const stool of day.stoolMarks) {
        const distance = Math.abs(mark.at - stool.at);
        if (distance < closest && overlaps(mark.at, stool.at)) {
          closest = distance;
          anchor = mark;
        }
      }
    }
    let paired = false;
    for (const stool of day.stoolMarks) {
      if (overlaps(anchor.at, stool.at)) {
        pairedStoolIds.push(stool.eventId);
        paired = true;
      }
    }
    return { ...anchor, count: cluster.length, paired };
  });
  const lanes = new Map<string, { percent: number; width: number }>();
  const kinds = ["urine", "stool", "food", "pill"] as const;
  const marks = [
    ...day.urineMarks.map((mark) => ({ ...mark, kind: "urine" as const })),
    ...day.stoolMarks.map((mark) => ({ ...mark, kind: "stool" as const })),
    ...day.solidFoodMarks.map((mark) => ({ ...mark, kind: "food" as const })),
    ...pills.map((mark) => ({ ...mark, kind: "pill" as const })),
  ].sort(comparePointMarks);
  const markGroups: typeof marks[] = [];
  for (const mark of marks) {
    const group = markGroups.at(-1);
    if (group && overlaps(group.at(-1)!.at, mark.at)) group.push(mark);
    else markGroups.push([mark]);
  }
  for (const group of markGroups) {
    const present = kinds.filter((kind) => group.some((mark) => mark.kind === kind));
    if (present.length < 2 || (present[0] !== "urine" && !present.includes("food"))) continue;
    const width = 100 / present.length;
    for (const mark of group) {
      lanes.set(`${mark.kind}:${mark.eventId}`, { percent: (present.indexOf(mark.kind) + 0.5) * width, width: width - 2 });
    }
  }
  return { pills, pairedStools: new Set(pairedStoolIds), lanes };
}

export function createAnalysisVisualization(
  snapshot: CareSnapshot,
  baby: Baby,
  range: AnalysisRange,
  deviceNow = Date.now(),
  weeksBack = 0,
): AnalysisVisualization {
  const offset = snapshot.syncState?.serverClockOffsetMs;
  // Sleep starts and finishes use the server-aligned clock in synced families.
  const now = range === "SEVEN_DAYS" && Number.isFinite(offset) ? deviceNow + (offset ?? 0) : deviceNow;
  const window = rangeWindow(range, now, weeksBack);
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
  const solidFoodMarks = pointEvents.flatMap((event): SolidFoodMark[] =>
    event.eventType === "SOLID_FOOD" && event.extra?.kind === "SOLID_FOOD"
      ? [{ eventId: event.id, at: Date.parse(event.occurredAt), name: event.extra.name, note: event.note }]
      : []).sort(comparePointMarks);

  const originalSleepEnds = new Map<string, number | null>();
  const sleepRecords = liveEvents.flatMap((event): FlowSleepBand[] => {
    if (event.eventType !== "SLEEP") return [];
    const start = Date.parse(event.occurredAt);
    const rawEnd = event.endedAt ? Date.parse(event.endedAt) : now;
    // Keep the actual wake time for attribution. Only the visible bars stop at the week boundary.
    const end = Math.min(rawEnd, now);
    if (!Number.isFinite(start) || !Number.isFinite(rawEnd) || end < start) return [];
    // Weekly overlap groups can begin before the first displayed date.
    if (range !== "SEVEN_DAYS" && end < window.from) return [];
    const kind = rawEnd <= now ? completedSleepKind(event) : null;
    originalSleepEnds.set(event.id, event.endedAt ? rawEnd : null);
    return [{ eventId: event.id, start, end, ongoing: !event.endedAt, kind }];
  }).sort((left, right) => left.start - right.start || left.eventId.localeCompare(right.eventId));

  const week = range === "SEVEN_DAYS"
    ? createWeek(snapshot, baby, window.from, now, liveEvents, feedingByEvent, sleepRecords, diaperMarks, solidFoodMarks) : null;
  const metrics = calculateMetrics(snapshot, baby.id, window.from, window.to);

  return {
    range,
    ...window,
    metrics: week ? { ...metrics, sleepSeconds: week.totalSleepSeconds } : metrics,
    feedingMarks,
    diaperMarks,
    solidFoodMarks,
    sleepBands: timelineSleepBands(sleepRecords, originalSleepEnds, window.from, window.to),
    days: week?.days ?? [],
    weeklyAverages: week?.averages ?? null,
  };
}

function collectWeightRecords(snapshot: CareSnapshot, babyId: string, now = Date.now()): WeightRecord[] {
  const measurements = new Map(snapshot.measurementDetails.map((detail) => [detail.eventId, detail]));
  return snapshot.events.flatMap((event): WeightRecord[] => {
    if (event.babyId !== babyId || event.deletedAt) return [];
    const timestamp = Date.parse(event.occurredAt);
    const detail = event.eventType === "MEASUREMENT" ? measurements.get(event.id) : undefined;
    const grams = event.extra?.kind === "GROWTH" ? event.extra.weightG : detail?.kind === "WEIGHT" ? detail.value : null;
    // The screen clock updates once per second, while a freshly saved local event
    // carries a millisecond timestamp. Allow only a tiny render-clock tolerance so
    // a new weight does not briefly disappear without admitting future records.
    if (grams == null || !Number.isFinite(timestamp) || timestamp > now + 5_000) return [];
    return [{
      eventId: event.id,
      occurredAt: event.occurredAt,
      timestamp,
      valueG: grams,
      measuredAtFacility: Boolean(detail?.measuredAtFacility),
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

function isHeightMmValid(valueMm: number) {
  return Number.isInteger(valueMm) && valueMm >= 100 && valueMm <= 2500;
}

function collectHeightRecords(snapshot: CareSnapshot, babyId: string, now = Date.now()): HeightRecord[] {
  return snapshot.events.flatMap((event): HeightRecord[] => {
    if (event.babyId !== babyId || event.deletedAt || event.extra?.kind !== "GROWTH") return [];
    const heightMm = event.extra.heightMm;
    const timestamp = Date.parse(event.occurredAt);
    if (heightMm == null || !Number.isFinite(timestamp) || timestamp > now + 5_000) return [];
    return [{
      eventId: event.id,
      occurredAt: event.occurredAt,
      timestamp,
      valueMm: heightMm,
      note: event.note,
    }];
  }).sort((left, right) => left.timestamp - right.timestamp || left.eventId.localeCompare(right.eventId));
}

export function getHeightRecords(snapshot: CareSnapshot, babyId: string, now = Date.now()): HeightRecord[] {
  return collectHeightRecords(snapshot, babyId, now).filter((record) => isHeightMmValid(record.valueMm));
}

export function getInvalidHeightRecords(snapshot: CareSnapshot, babyId: string, now = Date.now()): HeightRecord[] {
  return collectHeightRecords(snapshot, babyId, now).filter((record) => !isHeightMmValid(record.valueMm));
}

export function createWeightScale(records: WeightRecord[]): WeightScale | null {
  if (records.length === 0) return null;
  return createGrowthScale(records.map((record) => record.valueG), [], 500);
}

export function createGrowthScale(
  values: readonly number[],
  referenceValues: readonly number[],
  minSpan: number,
  maxTicks = 8,
): WeightScale | null {
  const allValues = [...values, ...referenceValues].filter((value) => Number.isFinite(value));
  if (allValues.length === 0) return null;
  const valueMin = Math.min(...allValues);
  const valueMax = Math.max(...allValues);
  const rawSpan = valueMax - valueMin;
  const padding = Math.max(minSpan * 0.2, rawSpan * 0.08);
  const targetSpan = Math.max(minSpan, rawSpan + padding * 2);

  const steps = [1, 2, 5];
  const baseRough = targetSpan / Math.max(2, maxTicks - 2);
  let magnitude = 10 ** Math.floor(Math.log10(Math.max(1, baseRough)));
  let stepIndex = steps.findIndex((candidate) => candidate * magnitude >= baseRough);
  if (stepIndex < 0) {
    magnitude *= 10;
    stepIndex = 0;
  }

  let step = steps[stepIndex] * magnitude;
  let min = 0;
  let max = 0;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    step = steps[stepIndex] * magnitude;
    const center = (valueMin + valueMax) / 2;
    min = Math.max(0, Math.floor((center - targetSpan / 2) / step) * step);
    max = Math.ceil((center + targetSpan / 2) / step) * step;
    if (max - min < minSpan) max = Math.ceil((min + minSpan) / step) * step;
    if (min > valueMin) min = Math.max(0, Math.floor(valueMin / step) * step);
    if (max < valueMax) max = Math.ceil(valueMax / step) * step;
    const tickCount = Math.round((max - min) / step) + 1;
    if (tickCount <= maxTicks) break;
    stepIndex += 1;
    if (stepIndex >= steps.length) {
      stepIndex = 0;
      magnitude *= 10;
    }
  }

  const ticks: number[] = [];
  for (let value = min; value <= max + step * 0.001; value += step) {
    ticks.push(Math.round(value));
  }
  return { min, max, step, ticks: ticks.reverse() };
}

export function downsampleGrowthRecords<T extends { timestamp: number }>(records: readonly T[], maxPoints = 80): T[] {
  if (records.length <= maxPoints) return [...records];
  const result: T[] = [records[0]];
  const innerCount = maxPoints - 2;
  const step = (records.length - 2) / innerCount;
  for (let index = 0; index < innerCount; index += 1) {
    const pick = Math.min(records.length - 2, Math.max(1, Math.round(1 + index * step)));
    if (result.at(-1) !== records[pick]) result.push(records[pick]);
  }
  result.push(records[records.length - 1]);
  return result;
}
