import type { Baby, CareEvent } from "./domain";
import { tokyoDayStart } from "./time";

export type SupplementHistory = {
  events: readonly CareEvent[];
  blockedIds?: readonly string[];
  now: number;
};

export function lastSupplementRecordedToday(
  history: SupplementHistory,
  baby: Pick<Baby, "id" | "scopeId">,
  name: string,
) {
  const start = tokyoDayStart(history.now);
  const blocked = new Set(history.blockedIds);
  let latestMs = -Infinity;
  let latest: string | null = null;
  // Intake records store the selected name, not a preset ID. Renaming a preset
  // never retroactively reclassifies a child's saved intake history.
  for (const event of history.events) {
    if (event.scopeId !== baby.scopeId || event.babyId !== baby.id
      || event.eventType !== "SUPPLEMENT" || event.extra?.kind !== "SUPPLEMENT"
      || event.extra.name !== name || event.deletedAt || blocked.has(event.id)) continue;
    const time = Date.parse(event.occurredAt);
    if (time >= start && time <= history.now && time > latestMs) {
      latest = event.occurredAt;
      latestMs = time;
    }
  }
  return latest;
}
