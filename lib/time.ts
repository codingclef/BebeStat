import type { Baby, FeedingSegment } from "./domain";

export const TOKYO_DAY_MS = 86_400_000;
const TOKYO_OFFSET_MS = 9 * 3_600_000;
export const FAMILY_TIME_ZONE = "Asia/Tokyo";

/** Calendar-day boundary used by the BebeStat family beta, independent of device travel timezone. */
export function tokyoDayStart(value: number | Date) {
  const timestamp = value instanceof Date ? value.getTime() : value;
  const shifted = new Date(timestamp + TOKYO_OFFSET_MS);
  return Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) - TOKYO_OFFSET_MS;
}

export function toDateTimeLocal(iso: string) {
  return new Date(new Date(iso).getTime() + TOKYO_OFFSET_MS).toISOString().slice(0, 16);
}

export function fromDateTimeLocal(value: string) {
  return new Date(`${value}:00+09:00`).toISOString();
}

export function formatDateTimeLocalLabel(value: string) {
  const [date = "", time = ""] = value.split("T");
  const [year, month, day] = date.split("-");
  return year && month && day && time ? `${year}/${month}/${day} ${time}` : value;
}

export function localDateKey(value: string | number | Date) {
  const timestamp = value instanceof Date ? value.getTime() : typeof value === "number" ? value : new Date(value).getTime();
  const date = new Date(timestamp + TOKYO_OFFSET_MS);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

const timelineDateFormatters = {
  ko: new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", timeZone: FAMILY_TIME_ZONE }),
  ja: new Intl.DateTimeFormat("ja-JP", { month: "long", day: "numeric", timeZone: FAMILY_TIME_ZONE }),
};

const timelineDateWithYearFormatters = {
  ko: new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "long", day: "numeric", timeZone: FAMILY_TIME_ZONE }),
  ja: new Intl.DateTimeFormat("ja-JP", { year: "numeric", month: "long", day: "numeric", timeZone: FAMILY_TIME_ZONE }),
};

const clockFormatters = {
  ko: new Intl.DateTimeFormat("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: FAMILY_TIME_ZONE }),
  ja: new Intl.DateTimeFormat("ja-JP", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: FAMILY_TIME_ZONE }),
};

export function timelineDateLabel(iso: string, now: number, locale: "ko" | "ja") {
  const key = localDateKey(iso);
  if (key === localDateKey(now)) return locale === "ko" ? "오늘" : "今日";
  if (key === localDateKey(now - TOKYO_DAY_MS)) return locale === "ko" ? "어제" : "昨日";
  const todayYear = new Date(now + TOKYO_OFFSET_MS).getUTCFullYear();
  const eventYear = new Date(new Date(iso).getTime() + TOKYO_OFFSET_MS).getUTCFullYear();
  const formatter = eventYear === todayYear ? timelineDateFormatters[locale] : timelineDateWithYearFormatters[locale];
  return formatter.format(new Date(iso));
}

export function formatClock(iso: string, locale: "ko" | "ja") {
  return clockFormatters[locale].format(new Date(iso));
}

export function formatDuration(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, "0");
  const seconds = Math.floor(totalSeconds % 60).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
}

export function formatHoursMinutes(seconds: number, locale: "ko" | "ja") {
  if (!Number.isFinite(seconds)) return "—";
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (locale === "ja") return hours ? `${hours}時間${minutes}分` : `${minutes}分`;
  return hours ? `${hours}시간 ${minutes}분` : `${minutes}분`;
}

export function formatSleepDuration(seconds: number, locale: "ko" | "ja") {
  return seconds < 3600 ? formatDuration(seconds) : formatHoursMinutes(seconds, locale);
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

export function breastFeedingLimitReachedAt(segments: FeedingSegment[], now = Date.now()) {
  let remainingMs = 30 * 60 * 1000;
  for (const segment of [...segments].sort((left, right) => left.sequence - right.sequence)) {
    const start = Date.parse(segment.startedAt);
    const end = segment.endedAt ? Date.parse(segment.endedAt) : now;
    const durationMs = Math.max(0, end - start);
    if (durationMs >= remainingMs) return new Date(start + remainingMs).toISOString();
    remainingMs -= durationMs;
  }
  return null;
}

export function babyAgeLabel(baby: Baby, locale: "ko" | "ja", now = new Date()) {
  const birth = new Date(`${baby.birthDate}T${baby.birthTime ?? "00:00"}:00+09:00`);
  const elapsedMs = Math.max(0, now.getTime() - birth.getTime());
  const days = Math.floor(elapsedMs / 86_400_000);
  if (!baby.birthTime) return locale === "ko" ? `생후 ${days}일` : `生後${days}日`;
  const hours = Math.floor(elapsedMs / 3_600_000);
  return locale === "ko" ? `생후 ${days}일 · ${hours}시간` : `生後${days}日 · ${hours}時間`;
}
