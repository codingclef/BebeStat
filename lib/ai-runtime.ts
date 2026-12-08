export const AI_CONSENT_VERSION = "family-beta-v3";

export const AI_RUNTIME_LIMITS = {
  requestBodyBytes: 8_192,
  imageRequestBodyBytes: 4_100_000,
  imageBytes: 3_000_000,
  imageSourceBytes: 20_000_000,
  imageLongEdge: 2_048,
  imagePixels: 2_048 * 2_048,
  userTextCharacters: 1_500,
  plannerTimeoutMs: 10_000,
  answerTimeoutMs: 30_000,
  totalTimeoutMs: 40_000,
} as const;

export type AiLocale = "ko-KR" | "ja-JP";
export type AiThreadScope = "GENERAL" | "CHILD";
export type AiTurnStatus =
  | "RECEIVED"
  | "CONTEXT_READY"
  | "GENERATING"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED";

export type AiPublicErrorCode =
  | "AI_NOT_AVAILABLE"
  | "AI_NEW_TURNS_DISABLED"
  | "AI_AUTH_REQUIRED"
  | "AI_REQUEST_REJECTED"
  | "AI_INVALID_REQUEST"
  | "AI_ACCESS_DENIED"
  | "AI_CONSENT_REQUIRED"
  | "AI_TURN_IN_PROGRESS"
  | "AI_LIMIT_REACHED"
  | "AI_STATE_INVALID"
  | "AI_PROVIDER_TIMEOUT"
  | "AI_PROVIDER_FAILED"
  | "AI_UNAVAILABLE";

export class AiRuntimeError extends Error {
  constructor(
    public readonly code: AiPublicErrorCode,
    public readonly status: number,
  ) {
    super(code);
    this.name = "AiRuntimeError";
  }
}

export function getAiRuntimeFlags() {
  const provider = process.env.BEBESTAT_AI_PROVIDER ?? process.env.HARUWA_AI_PROVIDER;
  return {
    featureEnabled: (process.env.BEBESTAT_AI_FEATURE_ENABLED ?? process.env.HARUWA_AI_FEATURE_ENABLED) === "true",
    newTurnsEnabled: (process.env.BEBESTAT_AI_NEW_TURNS_ENABLED ?? process.env.HARUWA_AI_NEW_TURNS_ENABLED) === "true",
    provider: provider === "mock" || provider === "openai" ? provider : null,
  };
}

export function assertAiFeatureEnabled() {
  const flags = getAiRuntimeFlags();
  if (!flags.featureEnabled) throw new AiRuntimeError("AI_NOT_AVAILABLE", 404);
  if (!flags.provider) throw new AiRuntimeError("AI_NOT_AVAILABLE", 404);
  return flags;
}

export function assertAiNewTurnsEnabled() {
  const flags = assertAiFeatureEnabled();
  if (!flags.newTurnsEnabled) throw new AiRuntimeError("AI_NEW_TURNS_DISABLED", 503);
  return flags;
}

export function isAiLocale(value: unknown): value is AiLocale {
  return value === "ko-KR" || value === "ja-JP";
}

export function isAiThreadScope(value: unknown): value is AiThreadScope {
  return value === "GENERAL" || value === "CHILD";
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string"
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export function isExactObject(
  value: unknown,
  allowedKeys: readonly string[],
): value is Record<string, unknown> {
  return typeof value === "object"
    && value !== null
    && !Array.isArray(value)
    && Object.keys(value).every((key) => allowedKeys.includes(key));
}
