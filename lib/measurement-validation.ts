import type { Locale, MeasurementKind } from "./domain";

export const MIN_WEIGHT_G = 100;
export const MAX_WEIGHT_G = 99_999;
export const MIN_TEMPERATURE_C = 30;
export const MAX_TEMPERATURE_C = 45;
export const LOCAL_VALIDATION_ERROR_PREFIX = "LOCAL_VALIDATION:";

export function isMeasurementValueValid(kind: MeasurementKind, value: number) {
  if (!Number.isFinite(value)) return false;
  return kind === "WEIGHT"
    ? value >= MIN_WEIGHT_G && value <= MAX_WEIGHT_G
    : value >= MIN_TEMPERATURE_C && value <= MAX_TEMPERATURE_C;
}

export function measurementValueError(kind: MeasurementKind, locale: Locale = "ko") {
  if (kind === "WEIGHT") {
    return locale === "ko"
      ? "체중은 100g 이상 99,999g 이하로 입력해주세요."
      : "体重は100g以上99,999g以下で入力してください。";
  }
  return locale === "ko"
    ? "체온은 30.0°C 이상 45.0°C 이하로 입력해주세요."
    : "体温は30.0°C以上45.0°C以下で入力してください。";
}
