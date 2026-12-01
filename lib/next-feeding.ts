import type { CareSnapshot } from "./domain";

const MIN_INTERVAL_MINUTES = 30;
const MAX_INTERVAL_MINUTES = 480;
const INTERVAL_STEP_MINUTES = 15;

export type FeedingIntervals = { breastMilkMinutes: number; formulaMinutes: number };

export const DEFAULT_FEEDING_INTERVALS: Readonly<FeedingIntervals> = { breastMilkMinutes: 150, formulaMinutes: 180 };
export const FEEDING_INTERVAL_OPTIONS = Array.from(
  { length: (MAX_INTERVAL_MINUTES - MIN_INTERVAL_MINUTES) / INTERVAL_STEP_MINUTES + 1 },
  (_, index) => MIN_INTERVAL_MINUTES + index * INTERVAL_STEP_MINUTES,
);

export function isFeedingIntervalMinutes(minutes: number) {
  return minutes >= MIN_INTERVAL_MINUTES && minutes <= MAX_INTERVAL_MINUTES && minutes % INTERVAL_STEP_MINUTES === 0;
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
    if (!Number.isFinite(startedAt) || startedAt > now || (result && result.startedAt >= startedAt)) return result;
    return { eventId: event.id, startedAt };
  }, null);
  if (!latest) return null;

  const detail = snapshot.feedingDetails.find((item) => item.eventId === latest.eventId);
  if (!detail || (detail.method === "BOTTLE" && !detail.milkType)) return null;
  const source = detail.method === "BREAST" ? "BREAST" : detail.milkType!;
  const intervalMinutes = source === "FORMULA" ? intervals.formulaMinutes : intervals.breastMilkMinutes;
  return { expectedAt: latest.startedAt + intervalMinutes * 60_000, intervalMinutes, source };
}
