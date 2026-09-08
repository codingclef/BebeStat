import type { CareSnapshot } from "./domain";

const BREAST_MILK_INTERVAL_MINUTES = 150;
const FORMULA_INTERVAL_MINUTES = 180;

export type NextFeedingEstimate = {
  expectedAt: number;
  intervalMinutes: 150 | 180;
  source: "BREAST" | "EXPRESSED_BREAST_MILK" | "FORMULA";
};

export function nextFeedingEstimate(snapshot: Pick<CareSnapshot, "activeTimers" | "events" | "feedingDetails">, babyId: string, now: number): NextFeedingEstimate | null {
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
  const intervalMinutes = source === "FORMULA" ? FORMULA_INTERVAL_MINUTES : BREAST_MILK_INTERVAL_MINUTES;
  return { expectedAt: latest.startedAt + intervalMinutes * 60_000, intervalMinutes, source };
}
