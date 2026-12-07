import type { BabyFeedingInterval, CareSnapshot, FeedingIntervalKind, Locale } from "./domain";

const INTERVAL_STEP_MINUTES = 10;
export const MAX_FEEDING_INTERVAL_HOURS = 8;

export type FeedingIntervals = { breastMilkMinutes: number; formulaMinutes: number };

export const DEFAULT_FEEDING_INTERVALS: Readonly<FeedingIntervals> = { breastMilkMinutes: 150, formulaMinutes: 180 };
export const FEEDING_INTERVAL_KEYS = { BREAST_MILK: "breastMilkMinutes", FORMULA: "formulaMinutes" } as const satisfies Record<FeedingIntervalKind, keyof FeedingIntervals>;
export const FEEDING_INTERVAL_HOURS = Array.from({ length: MAX_FEEDING_INTERVAL_HOURS }, (_, index) => index + 1);
export const FEEDING_INTERVAL_MINUTES = Array.from({ length: 60 / INTERVAL_STEP_MINUTES }, (_, index) => index * INTERVAL_STEP_MINUTES);

export function isFeedingIntervalMinutes(minutes: number) {
  return minutes >= 60 && minutes <= MAX_FEEDING_INTERVAL_HOURS * 60 && minutes % INTERVAL_STEP_MINUTES === 0;
}

export function isStoredFeedingIntervalMinutes(minutes: unknown): minutes is number {
  if (typeof minutes !== "number") return false;
  return isFeedingIntervalMinutes(minutes) || (minutes >= 30 && minutes <= MAX_FEEDING_INTERVAL_HOURS * 60 && minutes % 15 === 0);
}

export function feedingIntervalsForBaby(intervals: BabyFeedingInterval[] | undefined, babyId: string): FeedingIntervals {
  const result = { ...DEFAULT_FEEDING_INTERVALS };
  for (const interval of intervals ?? []) {
    const edit = interval.pending ?? interval.saved;
    if (interval.babyId === babyId && edit) result[FEEDING_INTERVAL_KEYS[interval.kind]] = edit.minutes;
  }
  return result;
}

export type NextFeedingEstimate = {
  expectedAt: number;
  intervalMinutes: number;
  source: "BREAST" | "EXPRESSED_BREAST_MILK" | "FORMULA";
};

export function nextFeedingEstimate(
  snapshot: Pick<CareSnapshot, "activeTimers" | "events" | "feedingDetails">,
  babyId: string,
  now: number,
  intervals = DEFAULT_FEEDING_INTERVALS,
): NextFeedingEstimate | null {
  if (snapshot.activeTimers.some((timer) => timer.babyId === babyId)) return null;

  const latest = snapshot.events.reduce<{ eventId: string; startedAt: number } | null>((result, event) => {
    if (event.babyId !== babyId || event.eventType !== "FEEDING") return result;
    const startedAt = new Date(event.occurredAt).getTime();
    if (!Number.isFinite(startedAt) || startedAt > now) return result;
    if (result && (startedAt < result.startedAt || (startedAt === result.startedAt && event.id <= result.eventId))) return result;
    return { eventId: event.id, startedAt };
  }, null);
  if (!latest) return null;

  const detail = snapshot.feedingDetails.find((item) => item.eventId === latest.eventId);
  if (!detail || (detail.method === "BOTTLE" && !detail.milkType)) return null;
  const source = detail.method === "BREAST" ? "BREAST" : detail.milkType!;
  const intervalMinutes = source === "FORMULA" ? intervals.formulaMinutes : intervals.breastMilkMinutes;
  return { expectedAt: latest.startedAt + intervalMinutes * 60_000, intervalMinutes, source };
}

export function formatFeedingInterval(totalMinutes: number, locale: Locale) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return [hours && `${hours}${locale === "ko" ? "시간" : "時間"}`, minutes && `${minutes}${locale === "ko" ? "분" : "分"}`]
    .filter(Boolean).join(locale === "ko" ? " " : "");
}
