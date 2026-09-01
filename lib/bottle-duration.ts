export const MAX_BOTTLE_FEEDING_DURATION_SECONDS = 6 * 60 * 60;

export function isBottleFeedingDurationValid(value: number | null | undefined) {
  return value === null
    || value === undefined
    || (Number.isInteger(value) && value >= 1 && value <= MAX_BOTTLE_FEEDING_DURATION_SECONDS);
}

export function bottleDurationFromParts(minutes: string, seconds: string) {
  const hasValue = minutes.trim() !== "" || seconds.trim() !== "";
  if (!hasValue) return { valid: true as const, value: null };

  const minuteValue = minutes.trim() === "" ? 0 : Number(minutes);
  const secondValue = seconds.trim() === "" ? 0 : Number(seconds);
  const value = minuteValue * 60 + secondValue;
  const valid = Number.isInteger(minuteValue)
    && Number.isInteger(secondValue)
    && minuteValue >= 0
    && secondValue >= 0
    && secondValue <= 59
    && isBottleFeedingDurationValid(value);
  return { valid, value: valid ? value : null };
}

export function bottleDurationParts(value: number | null | undefined) {
  if (!isBottleFeedingDurationValid(value) || value === null || value === undefined) {
    return { minutes: "", seconds: "" };
  }
  return { minutes: String(Math.floor(value / 60)), seconds: String(value % 60) };
}

export function formatBottleFeedingDuration(value: number | null | undefined, locale: "ko" | "ja") {
  if (!value || !isBottleFeedingDurationValid(value)) return null;
  const minutes = Math.floor(value / 60);
  const seconds = value % 60;
  if (locale === "ko") return `${minutes > 0 ? `${minutes}분 ` : ""}${seconds > 0 ? `${seconds}초` : ""}`.trim();
  return `${minutes > 0 ? `${minutes}分` : ""}${seconds > 0 ? `${seconds}秒` : ""}`;
}
