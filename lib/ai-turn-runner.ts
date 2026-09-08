import { validateFactRequestPlan } from "@/lib/ai-fact-plan";
import { validateAiEvidence } from "@/lib/ai-evidence";
import type { AiImageInput } from "@/lib/ai-image";
import type { AiProvider, AiProviderAnswer, AiProviderUsage } from "@/lib/ai-provider";
import {
  AI_RUNTIME_LIMITS,
  AiRuntimeError,
  type AiLocale,
  type AiThreadScope,
  type AiTurnStatus,
} from "@/lib/ai-runtime";

export type AiTurnStore = {
  getThreadContext(input: { userId: string; threadId: string }): Promise<{ scope: AiThreadScope }>;
  createTurn(input: {
    userId: string;
    threadId: string;
    clientTurnId: string;
    userText: string;
    locale: AiLocale;
  }): Promise<{ turnId: string; status: AiTurnStatus; created: boolean }>;
  prepareGeneralContext(input: { userId: string; turnId: string }): Promise<void>;
  buildChildFacts(input: { userId: string; turnId: string; plan: unknown }): Promise<unknown>;
  reserveProviderCost(input: {
    userId: string;
    turnId: string;
    stage: "PLANNER" | "ANSWER";
    providerKey: string;
    modelKey: string;
    costMicrousd: number;
  }): Promise<void>;
  settleProviderCost(input: {
    userId: string;
    turnId: string;
    stage: "PLANNER" | "ANSWER";
    usage: AiProviderUsage;
  }): Promise<void>;
  startGenerating(input: { userId: string; turnId: string; providerKey: string; modelKey: string }): Promise<void>;
  completeTurn(input: { userId: string; turnId: string; answer: AiProviderAnswer }): Promise<void>;
  failTurn(input: { userId: string; turnId: string; errorCode: string }): Promise<void>;
};

export type AiTurnRunInput = {
  userId: string;
  threadId: string;
  clientTurnId: string;
  userText: string;
  locale: AiLocale;
  image: AiImageInput | null;
};

export type AiTurnRunResult = {
  turnId: string;
  status: AiTurnStatus;
  created: boolean;
};

class AiProviderTimeoutError extends AiRuntimeError {
  constructor() {
    super("AI_PROVIDER_TIMEOUT", 504);
  }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new AiProviderTimeoutError()), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function safeFailureCode(error: unknown) {
  if (error instanceof AiRuntimeError) return error.code;
  if (error instanceof Error && error.name === "AiFactPlanValidationError") return "AI_FACT_PLAN_INVALID";
  if (error instanceof Error && error.name === "AiEvidenceValidationError") return "AI_EVIDENCE_INVALID";
  if (error instanceof Error && error.name === "AiStoreError") return "AI_UNAVAILABLE";
  return "AI_PROVIDER_FAILED";
}

function publicRuntimeError(error: unknown) {
  if (error instanceof AiRuntimeError) return error;
  if (error instanceof Error && error.name === "AiStoreError") return error;
  if (error instanceof Error && error.name === "AiFactPlanValidationError") {
    return new AiRuntimeError("AI_INVALID_REQUEST", 400);
  }
  if (error instanceof Error && error.name === "AiEvidenceValidationError") {
    return new AiRuntimeError("AI_PROVIDER_FAILED", 502);
  }
  return new AiRuntimeError("AI_PROVIDER_FAILED", 502);
}

function assertProviderUsage(
  usage: AiProviderUsage,
  providerKey: string,
  modelKey: string,
) {
  if (usage.providerKey !== providerKey || usage.modelKey !== modelKey
    || !Number.isSafeInteger(usage.inputTokens) || usage.inputTokens < 0
    || !Number.isSafeInteger(usage.outputTokens) || usage.outputTokens < 0
    || !Number.isSafeInteger(usage.costMicrousd) || usage.costMicrousd < 0) {
    throw new AiRuntimeError("AI_PROVIDER_FAILED", 502);
  }
}

function combineUsage(plan: AiProviderUsage | null, answer: AiProviderAnswer): AiProviderAnswer {
  const combined = {
    ...answer,
    inputTokens: (plan?.inputTokens ?? 0) + answer.inputTokens,
    outputTokens: (plan?.outputTokens ?? 0) + answer.outputTokens,
    costMicrousd: (plan?.costMicrousd ?? 0) + answer.costMicrousd,
  };
  assertProviderUsage(combined, answer.providerKey, answer.modelKey);
  return combined;
}

export async function runAiTurn(
  store: AiTurnStore,
  provider: AiProvider,
  input: AiTurnRunInput,
): Promise<AiTurnRunResult> {
  const startedAt = Date.now();
  const context = await store.getThreadContext({ userId: input.userId, threadId: input.threadId });
  const createdTurn = await store.createTurn({
    userId: input.userId,
    threadId: input.threadId,
    clientTurnId: input.clientTurnId,
    userText: input.userText,
    locale: input.locale,
  });
  if (!createdTurn.created) return createdTurn;

  const turnId = createdTurn.turnId;
  try {
    let facts: unknown | null = null;
    let planUsage: AiProviderUsage | null = null;
    if (context.scope === "CHILD") {
      if (provider.plannerCostReservationMicrousd > 0) {
        await store.reserveProviderCost({
          userId: input.userId,
          turnId,
          stage: "PLANNER",
          providerKey: provider.providerKey,
          modelKey: provider.plannerModelKey,
          costMicrousd: provider.plannerCostReservationMicrousd,
        });
      }
      const remainingMs = Math.max(1, AI_RUNTIME_LIMITS.totalTimeoutMs - (Date.now() - startedAt));
      const planResult = await withTimeout(
        provider.plan({ locale: input.locale, userText: input.userText }),
        Math.min(AI_RUNTIME_LIMITS.plannerTimeoutMs, remainingMs),
      );
      assertProviderUsage(planResult, provider.providerKey, provider.plannerModelKey);
      if (provider.plannerCostReservationMicrousd > 0) {
        await store.settleProviderCost({
          userId: input.userId,
          turnId,
          stage: "PLANNER",
          usage: planResult,
        });
      }
      planUsage = planResult;
      const plan = validateFactRequestPlan(planResult.plan);
      facts = await store.buildChildFacts({ userId: input.userId, turnId, plan });
    } else {
      await store.prepareGeneralContext({ userId: input.userId, turnId });
    }

    await store.startGenerating({
      userId: input.userId,
      turnId,
      providerKey: provider.providerKey,
      modelKey: provider.answerModelKey,
    });

    if (provider.answerCostReservationMicrousd > 0) {
      await store.reserveProviderCost({
        userId: input.userId,
        turnId,
        stage: "ANSWER",
        providerKey: provider.providerKey,
        modelKey: provider.answerModelKey,
        costMicrousd: provider.answerCostReservationMicrousd,
      });
    }

    const remainingMs = AI_RUNTIME_LIMITS.totalTimeoutMs - (Date.now() - startedAt);
    if (remainingMs <= 0) throw new AiProviderTimeoutError();
    const answer = await withTimeout(
      provider.answer({
        scope: context.scope,
        locale: input.locale,
        userText: input.userText,
        facts,
        image: input.image,
      }),
      Math.min(AI_RUNTIME_LIMITS.answerTimeoutMs, remainingMs),
    );
    assertProviderUsage(answer, provider.providerKey, provider.answerModelKey);
    if (provider.answerCostReservationMicrousd > 0) {
      await store.settleProviderCost({
        userId: input.userId,
        turnId,
        stage: "ANSWER",
        usage: answer,
      });
    }
    validateAiEvidence({ scope: context.scope, text: answer.text, facts, claims: answer.evidenceClaims });
    if (Date.now() - startedAt >= AI_RUNTIME_LIMITS.totalTimeoutMs) throw new AiProviderTimeoutError();

    await store.completeTurn({ userId: input.userId, turnId, answer: combineUsage(planUsage, answer) });
    return { turnId, status: "COMPLETED", created: true };
  } catch (error) {
    await store.failTurn({ userId: input.userId, turnId, errorCode: safeFailureCode(error) }).catch(() => undefined);
    throw publicRuntimeError(error);
  }
}
