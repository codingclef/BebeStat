import type { CareEvent } from "./domain";

export function completedSleepEndTimes(events: readonly Pick<CareEvent, "eventType" | "occurredAt" | "endedAt" | "deletedAt">[]) {
  const endTimes: number[] = [];
  for (const event of events) {
    if (event.eventType !== "SLEEP" || event.deletedAt || !event.endedAt) continue;
    const start = Date.parse(event.occurredAt);
    const end = Date.parse(event.endedAt);
    if (end >= start) endTimes.push(end);
  }
  return endTimes.sort((left, right) => right - left);
}
