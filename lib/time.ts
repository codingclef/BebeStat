import type { Baby, FeedingSegment } from "./domain";

export type SummaryRange = "TODAY" | "LAST_24_HOURS";

export function summaryCutoff(range: SummaryRange, now: number) {
  if (range === "LAST_24_HOURS") return now - 86_400_000;
  const localMidnight = new Date(now);
  localMidnight.setHours(0, 0, 0, 0);
  return localMidnight.getTime();
}

export function toDateTimeLocal(iso: string) {
  const date = new Date(iso);
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

export function fromDateTimeLocal(value: string) {
  return new Date(value).toISOString();
}

export function formatClock(iso: string, locale: "ko" | "ja") {
  return new Intl.DateTimeFormat(locale === "ko" ? "ko-KR" : "ja-JP", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

export function formatDuration(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, "0");
  const seconds = Math.floor(totalSeconds % 60).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
}

export function segmentSeconds(segment: FeedingSegment, now = Date.now()) {
  const start = new Date(segment.startedAt).getTime();
  const end = segment.endedAt ? new Date(segment.endedAt).getTime() : now;
  return Math.max(0, Math.floor((end - start) / 1000));
}

export function sideTotals(segments: FeedingSegment[], now = Date.now()) {
  return segments.reduce((totals, segment) => {
    totals[segment.side] += segmentSeconds(segment, now);
    return totals;
  }, { LEFT: 0, RIGHT: 0 });
}

export function babyAgeLabel(baby: Baby, locale: "ko" | "ja", now = new Date()) {
  const birth = new Date(`${baby.birthDate}T${baby.birthTime ?? "00:00"}:00`);
  const elapsedMs = Math.max(0, now.getTime() - birth.getTime());
  const days = Math.floor(elapsedMs / 86_400_000);
  if (!baby.birthTime) return locale === "ko" ? `생후 ${days}일` : `生後${days}日`;
  const hours = Math.floor(elapsedMs / 3_600_000);
  return locale === "ko" ? `생후 ${days}일 · ${hours}시간` : `生後${days}日 · ${hours}時間`;
}
