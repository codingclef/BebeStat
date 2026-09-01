export const AI_FACT_WINDOWS = [
  "TODAY_LOCAL",
  "ROLLING_24H",
  "ROLLING_72H",
  "LAST_7_COMPLETE_DAYS",
] as const;

export const AI_FACT_METRICS = [
  "FEEDING_COUNT",
  "BREAST_COUNT",
  "BOTTLE_COUNT",
  "BOTTLE_ML",
  "BREASTFEEDING_SECONDS",
  "URINE_COUNT",
  "STOOL_COUNT",
  "SLEEP_SECONDS",
  "TEMPERATURE_RANGE",
  "LATEST_WEIGHT",
] as const;

export const AI_TIMELINE_EVENT_TYPES = [
  "FEEDING",
  "DIAPER",
  "SLEEP",
  "MEASUREMENT",
] as const;

export const AI_GUIDE_TOPICS = [
  "FEEDING",
  "DIAPER",
  "SLEEP",
  "WEIGHT",
  "TEMPERATURE",
] as const;

export const AI_FACT_PLAN_LIMITS = {
  maxBytes: 4_096,
  maxWindows: AI_FACT_WINDOWS.length,
  maxMetrics: AI_FACT_METRICS.length,
  maxTimelineEventTypes: AI_TIMELINE_EVENT_TYPES.length,
  maxTimelineItems: 20,
  maxGuideTopics: AI_GUIDE_TOPICS.length,
} as const;

export type AiFactWindow = (typeof AI_FACT_WINDOWS)[number];
export type AiFactMetric = (typeof AI_FACT_METRICS)[number];
export type AiTimelineEventType = (typeof AI_TIMELINE_EVENT_TYPES)[number];
export type AiGuideTopic = (typeof AI_GUIDE_TOPICS)[number];

export type FactRequestPlan = {
  windows: AiFactWindow[];
  metrics: AiFactMetric[];
  timeline_event_types: AiTimelineEventType[];
  timeline_limit: number;
  guide_topics: AiGuideTopic[];
};

export type AiFactPlanErrorCode =
  | "AI_FACT_PLAN_INVALID_SHAPE"
  | "AI_FACT_PLAN_UNKNOWN_FIELD"
  | "AI_FACT_PLAN_TOO_LARGE"
  | "AI_FACT_PLAN_INVALID_WINDOW"
  | "AI_FACT_PLAN_INVALID_METRIC"
  | "AI_FACT_PLAN_INVALID_TIMELINE_TYPE"
  | "AI_FACT_PLAN_INVALID_GUIDE_TOPIC"
  | "AI_FACT_PLAN_DUPLICATE_VALUE"
  | "AI_FACT_PLAN_LIMIT_EXCEEDED"
  | "AI_FACT_PLAN_TIMELINE_LIMIT_INVALID"
  | "AI_FACT_PLAN_WINDOW_REQUIRED";

export class AiFactPlanValidationError extends Error {
  constructor(public readonly code: AiFactPlanErrorCode) {
    super(code);
    this.name = "AiFactPlanValidationError";
  }
}

const PLAN_FIELDS = [
  "windows",
  "metrics",
  "timeline_event_types",
  "timeline_limit",
  "guide_topics",
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseEnumArray<const T extends readonly string[]>(
  value: unknown,
  allowlist: T,
  maximum: number,
  invalidCode: AiFactPlanErrorCode,
): Array<T[number]> {
  if (!Array.isArray(value)) throw new AiFactPlanValidationError("AI_FACT_PLAN_INVALID_SHAPE");
  if (value.length > maximum) throw new AiFactPlanValidationError("AI_FACT_PLAN_LIMIT_EXCEEDED");

  const allowed = new Set<string>(allowlist);
  if (value.some((item) => typeof item !== "string" || !allowed.has(item))) {
    throw new AiFactPlanValidationError(invalidCode);
  }
  if (new Set(value).size !== value.length) {
    throw new AiFactPlanValidationError("AI_FACT_PLAN_DUPLICATE_VALUE");
  }
  return [...value] as Array<T[number]>;
}

export function validateFactRequestPlan(input: unknown): FactRequestPlan {
  if (!isRecord(input)) throw new AiFactPlanValidationError("AI_FACT_PLAN_INVALID_SHAPE");

  const serialized = JSON.stringify(input);
  if (new TextEncoder().encode(serialized).byteLength > AI_FACT_PLAN_LIMITS.maxBytes) {
    throw new AiFactPlanValidationError("AI_FACT_PLAN_TOO_LARGE");
  }

  const keys = Object.keys(input);
  if (keys.some((key) => !PLAN_FIELDS.includes(key as (typeof PLAN_FIELDS)[number]))) {
    throw new AiFactPlanValidationError("AI_FACT_PLAN_UNKNOWN_FIELD");
  }
  if (PLAN_FIELDS.some((field) => !(field in input))) {
    throw new AiFactPlanValidationError("AI_FACT_PLAN_INVALID_SHAPE");
  }

  const windows = parseEnumArray(
    input.windows,
    AI_FACT_WINDOWS,
    AI_FACT_PLAN_LIMITS.maxWindows,
    "AI_FACT_PLAN_INVALID_WINDOW",
  );
  const metrics = parseEnumArray(
    input.metrics,
    AI_FACT_METRICS,
    AI_FACT_PLAN_LIMITS.maxMetrics,
    "AI_FACT_PLAN_INVALID_METRIC",
  );
  const timelineEventTypes = parseEnumArray(
    input.timeline_event_types,
    AI_TIMELINE_EVENT_TYPES,
    AI_FACT_PLAN_LIMITS.maxTimelineEventTypes,
    "AI_FACT_PLAN_INVALID_TIMELINE_TYPE",
  );
  const guideTopics = parseEnumArray(
    input.guide_topics,
    AI_GUIDE_TOPICS,
    AI_FACT_PLAN_LIMITS.maxGuideTopics,
    "AI_FACT_PLAN_INVALID_GUIDE_TOPIC",
  );

  if (!Number.isInteger(input.timeline_limit)
    || (input.timeline_limit as number) < 0
    || (input.timeline_limit as number) > AI_FACT_PLAN_LIMITS.maxTimelineItems) {
    throw new AiFactPlanValidationError("AI_FACT_PLAN_TIMELINE_LIMIT_INVALID");
  }
  const timelineLimit = input.timeline_limit as number;
  if ((timelineEventTypes.length === 0 && timelineLimit !== 0)
    || (timelineEventTypes.length > 0 && timelineLimit === 0)) {
    throw new AiFactPlanValidationError("AI_FACT_PLAN_TIMELINE_LIMIT_INVALID");
  }
  if (windows.length === 0 && (metrics.length > 0 || timelineEventTypes.length > 0)) {
    throw new AiFactPlanValidationError("AI_FACT_PLAN_WINDOW_REQUIRED");
  }

  return {
    windows,
    metrics,
    timeline_event_types: timelineEventTypes,
    timeline_limit: timelineLimit,
    guide_topics: guideTopics,
  };
}
