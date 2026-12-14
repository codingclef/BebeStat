import type { CareEvent, Locale, SleepKind } from "./domain";
import { TOKYO_DAY_MS, tokyoDayStart } from "./time";

export const sleepKinds = ["NAP", "NIGHT"] as const;

export function isSleepKind(value: unknown): value is SleepKind {
  return value === "NAP" || value === "NIGHT";
}

export function completedSleepKind(event: Pick<CareEvent, "occurredAt" | "endedAt" | "sleepKind">): SleepKind | null {
  const start = Date.parse(event.occurredAt);
  const end = Date.parse(event.endedAt ?? "");
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  if (isSleepKind(event.sleepKind)) return event.sleepKind;
  return tokyoDayStart(start) + TOKYO_DAY_MS < end ? "NIGHT" : "NAP";
}

/** One timeline day, newest first. Overlapping naps share a number. */
export function timelineNapNumbers(events: readonly Pick<CareEvent, "id" | "eventType" | "occurredAt" | "endedAt" | "sleepKind">[]) {
  const numbers = new Map<string, number>();
  let count = 0;
  let groupEnd = -Infinity;
  let groupNumber = 0;
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i];
    if (event.eventType !== "SLEEP" || !event.endedAt || completedSleepKind(event) !== "NAP") continue;
    const start = Date.parse(event.occurredAt);
    const end = Date.parse(event.endedAt);
    if (start === end) {
      numbers.set(event.id, ++count);
      continue;
    }
    if (start >= groupEnd) groupNumber = ++count;
    groupEnd = Math.max(groupEnd, end);
    numbers.set(event.id, groupNumber);
  }
  return numbers;
}

export function sleepKindLabel(kind: SleepKind | null | undefined, locale: Locale) {
  if (kind === "NAP") return locale === "ko" ? "낮잠" : "昼寝";
  if (kind === "NIGHT") return locale === "ko" ? "밤잠" : "夜の睡眠";
  return locale === "ko" ? "자동" : "自動";
}

export function sleepKindEditTime(timestamp: string, previous: string | undefined) {
  const previousMs = Date.parse(previous ?? "");
  return previousMs >= Date.parse(timestamp) ? new Date(previousMs + 1).toISOString() : timestamp;
}

export function hasValidSleepKind({ eventType, sleepKind, sleepKindEditedAt, sleepKindEditId }: CareEvent) {
  if (sleepKind === undefined) return sleepKindEditedAt === undefined && sleepKindEditId === undefined;
  if (eventType !== "SLEEP" || (sleepKind !== null && !isSleepKind(sleepKind))) return false;
  if (sleepKindEditedAt === undefined && sleepKindEditId === undefined) return true;
  return typeof sleepKindEditedAt === "string" && Number.isFinite(Date.parse(sleepKindEditedAt))
    && typeof sleepKindEditId === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(sleepKindEditId);
}
