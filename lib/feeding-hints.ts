import type { CareEvent, FeedingDetail, FeedingSegment, FeedingSide } from "./domain";
import { MAX_FUTURE_EVENT_MS } from "./care-validation";
import { TOKYO_DAY_MS } from "./time";

export const DEFAULT_BOTTLE_PRESETS = [40, 80, 100, 120] as const;

export type DynamicBottlePresets = {
  amounts: number[];
  isDynamic: boolean;
};

export type LastBreastSide = {
  side: FeedingSide;
  nextSide: FeedingSide;
  endedAt: string;
};

/**
 * Derive up to 4 bottle quick-amount presets from a baby's recent 7-day intake,
 * falling back to DEFAULT_BOTTLE_PRESETS for any remaining slots.
 */
export function dynamicBottlePresets(
  events: readonly CareEvent[],
  feedingDetails: readonly FeedingDetail[],
  babyId: string,
  now = Date.now(),
): DynamicBottlePresets {
  const detailsByEvent = new Map(feedingDetails.map((detail) => [detail.eventId, detail]));
  const cutoff = now - 7 * TOKYO_DAY_MS;
  const upperBound = now + MAX_FUTURE_EVENT_MS;
  const stats = new Map<number, { count: number; latestAt: number }>();

  for (const event of events) {
    if (event.babyId !== babyId || event.deletedAt || event.eventType !== "FEEDING") continue;
    const at = Date.parse(event.occurredAt);
    if (!Number.isFinite(at) || at < cutoff || at > upperBound) continue;
    const detail = detailsByEvent.get(event.id);
    if (detail?.method !== "BOTTLE" || !detail.amountKnown || detail.consumedMl === null) continue;
    if (!Number.isFinite(detail.consumedMl) || detail.consumedMl <= 0 || detail.consumedMl > 9_999) continue;
    const ml = Math.round(detail.consumedMl);
    if (ml <= 0) continue;
    const existing = stats.get(ml);
    if (existing) {
      existing.count += 1;
      existing.latestAt = Math.max(existing.latestAt, at);
    } else {
      stats.set(ml, { count: 1, latestAt: at });
    }
  }

  if (stats.size === 0) {
    return { amounts: [...DEFAULT_BOTTLE_PRESETS], isDynamic: false };
  }

  const picked = [...stats.entries()]
    .sort((left, right) => right[1].count - left[1].count || right[1].latestAt - left[1].latestAt || right[0] - left[0])
    .slice(0, 4)
    .map(([ml]) => ml);

  const selected = new Set(picked);
  for (const fallback of DEFAULT_BOTTLE_PRESETS) {
    if (selected.size >= 4) break;
    selected.add(fallback);
  }

  const amounts = [...selected].sort((left, right) => left - right);
  const isDynamic = amounts.some((amount, index) => amount !== DEFAULT_BOTTLE_PRESETS[index]);
  return { amounts, isDynamic };
}

/**
 * Find the last side used in the baby's most recently completed breastfeeding session.
 */
export function lastCompletedBreastSide(
  events: readonly CareEvent[],
  feedingDetails: readonly FeedingDetail[],
  feedingSegments: readonly FeedingSegment[],
  babyId: string,
): LastBreastSide | null {
  const detailsByEvent = new Map(feedingDetails.map((detail) => [detail.eventId, detail]));
  const segmentsByEvent = new Map<string, FeedingSegment[]>();
  for (const segment of feedingSegments) {
    const list = segmentsByEvent.get(segment.eventId);
    if (list) list.push(segment);
    else segmentsByEvent.set(segment.eventId, [segment]);
  }

  const completed = events
    .filter((event) =>
      event.babyId === babyId
      && !event.deletedAt
      && event.eventType === "FEEDING"
      && event.endedAt !== null
      && Number.isFinite(Date.parse(event.endedAt))
      && detailsByEvent.get(event.id)?.method === "BREAST"
      && (segmentsByEvent.get(event.id)?.length ?? 0) > 0,
    )
    .sort((left, right) => {
      const endDiff = Date.parse(right.endedAt!) - Date.parse(left.endedAt!);
      return endDiff !== 0 ? endDiff : right.occurredAt.localeCompare(left.occurredAt);
    });

  const latest = completed[0];
  if (!latest || !latest.endedAt) return null;
  const segments = [...(segmentsByEvent.get(latest.id) ?? [])].sort((left, right) => left.sequence - right.sequence);
  const lastSegment = segments.at(-1);
  if (!lastSegment) return null;
  return {
    side: lastSegment.side,
    nextSide: lastSegment.side === "LEFT" ? "RIGHT" : "LEFT",
    endedAt: latest.endedAt,
  };
}
