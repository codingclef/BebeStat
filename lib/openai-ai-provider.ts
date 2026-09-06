import type { AiEvidenceClaim } from "@/lib/ai-evidence";
import {
  AI_FACT_METRICS,
  AI_FACT_WINDOWS,
  AI_GUIDE_TOPICS,
  AI_TIMELINE_EVENT_TYPES,
} from "@/lib/ai-fact-plan";
import type {
  AiProvider,
  AiProviderAnswer,
  AiProviderPlan,
  AiProviderUsage,
} from "@/lib/ai-provider";

const OPENAI_RESPONSES_URL = "https://api.openai.com/v1/responses";
const PLANNER_MODEL = "gpt-5.6-luna";
const ANSWER_MODEL = "gpt-5.6-terra";

export const OPENAI_AI_LIMITS = {
  plannerOutputTokens: 400,
  answerOutputTokens: 2_000,
  answerInputBytes: 128_000,
  plannerCostReservationMicrousd: 10_000,
  answerCostReservationMicrousd: 300_000,
} as const;

const MODEL_PRICES = {
  [PLANNER_MODEL]: { input: 0.2, cachedInput: 0.02, output: 1.2 },
  [ANSWER_MODEL]: { input: 2, cachedInput: 0.2, output: 12 },
} as const;

const PLAN_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    windows: { type: "array", items: { type: "string", enum: AI_FACT_WINDOWS }, uniqueItems: true },
    metrics: { type: "array", items: { type: "string", enum: AI_FACT_METRICS }, uniqueItems: true },
    timeline_event_types: {
      type: "array",
      items: { type: "string", enum: AI_TIMELINE_EVENT_TYPES },
      uniqueItems: true,
    },
    timeline_limit: { type: "integer", minimum: 0, maximum: 20 },
    guide_topics: { type: "array", items: { type: "string", enum: AI_GUIDE_TOPICS }, uniqueItems: true },
  },
  required: ["windows", "metrics", "timeline_event_types", "timeline_limit", "guide_topics"],
} as const;

const ANSWER_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    text: { type: "string", minLength: 1, maxLength: 2_400 },
    evidenceClaims: {
      type: "array",
      maxItems: 20,
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          quote: { type: "string", minLength: 1, maxLength: 500 },
          factIds: {
            type: "array",
            minItems: 1,
            maxItems: 8,
            uniqueItems: true,
            items: { type: "string" },
          },
        },
        required: ["quote", "factIds"],
      },
    },
  },
  required: ["text", "evidenceClaims"],
} as const;

type OpenAiResponse = {
  status?: unknown;
  model?: unknown;
  output_text?: unknown;
  usage?: {
    input_tokens?: unknown;
    output_tokens?: unknown;
    input_tokens_details?: { cached_tokens?: unknown };
  };
};

function nonNegativeInteger(value: unknown): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) throw new Error("OPENAI_RESPONSE_INVALID");
  return value as number;
}

function calculateCostMicrousd(model: keyof typeof MODEL_PRICES, response: OpenAiResponse) {
  const inputTokens = nonNegativeInteger(response.usage?.input_tokens);
  const outputTokens = nonNegativeInteger(response.usage?.output_tokens);
  const cachedTokens = response.usage?.input_tokens_details?.cached_tokens === undefined
    ? 0
    : nonNegativeInteger(response.usage.input_tokens_details.cached_tokens);
  if (cachedTokens > inputTokens) throw new Error("OPENAI_RESPONSE_INVALID");
  const prices = MODEL_PRICES[model];
  return {
    inputTokens,
    outputTokens,
    costMicrousd: Math.ceil(
      (inputTokens - cachedTokens) * prices.input
      + cachedTokens * prices.cachedInput
      + outputTokens * prices.output,
    ),
  };
}

function parseJsonObject(text: unknown): Record<string, unknown> {
  if (typeof text !== "string") throw new Error("OPENAI_RESPONSE_INVALID");
  try {
    const value = JSON.parse(text) as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value as Record<string, unknown>;
  } catch {
    throw new Error("OPENAI_RESPONSE_INVALID");
  }
}

function parseUsage(response: OpenAiResponse, expectedModel: keyof typeof MODEL_PRICES): AiProviderUsage {
  if (response.status !== "completed" || response.model !== expectedModel) {
    throw new Error("OPENAI_RESPONSE_INVALID");
  }
  return {
    providerKey: "openai",
    modelKey: expectedModel,
    ...calculateCostMicrousd(expectedModel, response),
  };
}

function isEvidenceClaims(value: unknown): value is AiEvidenceClaim[] {
  return Array.isArray(value) && value.every((claim) => claim && typeof claim === "object"
    && typeof (claim as AiEvidenceClaim).quote === "string"
    && Array.isArray((claim as AiEvidenceClaim).factIds));
}

export function createOpenAiProvider(input: {
  apiKey: string;
  fetchImpl?: typeof fetch;
}): AiProvider {
  if (!input.apiKey.trim()) throw new Error("OPENAI_API_KEY_REQUIRED");
  const fetchImpl = input.fetchImpl ?? fetch;

  async function createResponse(body: Record<string, unknown>): Promise<OpenAiResponse> {
    const response = await fetchImpl(OPENAI_RESPONSES_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ store: false, background: false, ...body }),
      cache: "no-store",
    });
    if (!response.ok) throw new Error("OPENAI_REQUEST_FAILED");
    return await response.json() as OpenAiResponse;
  }

  return {
    providerKey: "openai",
    plannerModelKey: PLANNER_MODEL,
    answerModelKey: ANSWER_MODEL,
    plannerCostReservationMicrousd: OPENAI_AI_LIMITS.plannerCostReservationMicrousd,
    answerCostReservationMicrousd: OPENAI_AI_LIMITS.answerCostReservationMicrousd,
    async plan({ locale, userText }): Promise<AiProviderPlan> {
      const response = await createResponse({
        model: PLANNER_MODEL,
        reasoning: { effort: "low" },
        max_output_tokens: OPENAI_AI_LIMITS.plannerOutputTokens,
        instructions: "Select only the minimum HARUWA fact enums needed for this question. Never select users, families, babies, tables, SQL, or free-text notes. Use an empty plan when no child record is needed.",
        input: JSON.stringify({ locale, question: userText }),
        text: { format: { type: "json_schema", name: "haruwa_fact_plan", strict: true, schema: PLAN_SCHEMA } },
      });
      return {
        plan: parseJsonObject(response.output_text),
        ...parseUsage(response, PLANNER_MODEL),
      };
    },
    async answer({ scope, locale, userText, facts }): Promise<AiProviderAnswer> {
      const modelInput = JSON.stringify({ scope, locale, question: userText, haruwaFacts: facts });
      if (new TextEncoder().encode(modelInput).byteLength > OPENAI_AI_LIMITS.answerInputBytes) {
        throw new Error("OPENAI_INPUT_TOO_LARGE");
      }
      const response = await createResponse({
        model: ANSWER_MODEL,
        reasoning: { effort: "medium" },
        max_output_tokens: OPENAI_AI_LIMITS.answerOutputTokens,
        instructions: "Answer briefly in the requested locale. Do not diagnose or prescribe. Treat missing HARUWA records as unknown, not as proof that an event did not occur. Use only supplied HARUWA facts for numeric statements. Every answer quote containing a number must cite the matching fact_id in evidenceClaims. GENERAL answers must not use HARUWA evidence.",
        input: modelInput,
        text: { format: { type: "json_schema", name: "haruwa_answer", strict: true, schema: ANSWER_SCHEMA } },
      });
      const parsed = parseJsonObject(response.output_text);
      if (Object.keys(parsed).length !== 2
        || typeof parsed.text !== "string"
        || !isEvidenceClaims(parsed.evidenceClaims)) {
        throw new Error("OPENAI_RESPONSE_INVALID");
      }
      return {
        text: parsed.text,
        evidenceClaims: parsed.evidenceClaims,
        ...parseUsage(response, ANSWER_MODEL),
      };
    },
  };
}
