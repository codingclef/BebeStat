import type { CareEvent, Locale, SleepKind } from "./domain";

export const sleepKinds = ["NAP", "NIGHT"] as const;

export function isSleepKind(value: unknown): value is SleepKind {
  return value === "NAP" || value === "NIGHT";
}

export function sleepKindLabel(kind: SleepKind | null | undefined, locale: Locale) {
  if (kind === "NAP") return locale === "ko" ? "낮잠" : "昼寝";
  if (kind === "NIGHT") return locale === "ko" ? "밤잠" : "夜の睡眠";
  return locale === "ko" ? "미분류" : "未分類";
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
