import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AiProvider } from "@/lib/ai-provider";
import { AiRuntimeError } from "@/lib/ai-runtime";
import { runAiTurn, type AiTurnStore } from "@/lib/ai-turn-runner";

function makeStore(scope: "GENERAL" | "CHILD" = "CHILD") {
  return {
    getThreadContext: vi.fn().mockResolvedValue({ scope }),
    createTurn: vi.fn().mockResolvedValue({ turnId: "turn-1", status: "RECEIVED", created: true }),
    prepareGeneralContext: vi.fn().mockResolvedValue(undefined),
    buildChildFacts: vi.fn().mockResolvedValue({ windows: [] }),
    reserveProviderCost: vi.fn().mockResolvedValue(undefined),
    settleProviderCost: vi.fn().mockResolvedValue(undefined),
    startGenerating: vi.fn().mockResolvedValue(undefined),
    completeTurn: vi.fn().mockResolvedValue(undefined),
    failTurn: vi.fn().mockResolvedValue(undefined),
  } satisfies AiTurnStore;
}

function makeProvider(): AiProvider {
  return {
    providerKey: "mock",
    plannerModelKey: "mock-safe-v1",
    answerModelKey: "mock-safe-v1",
    plannerCostReservationMicrousd: 0,
    answerCostReservationMicrousd: 0,
    plan: vi.fn().mockResolvedValue({
      plan: {
        windows: ["ROLLING_24H"],
        metrics: ["URINE_COUNT"],
        timeline_event_types: ["DIAPER"],
        timeline_limit: 10,
        guide_topics: ["DIAPER"],
      },
      providerKey: "mock",
      modelKey: "mock-safe-v1",
      inputTokens: 0,
      outputTokens: 0,
      costMicrousd: 0,
    }),
    answer: vi.fn().mockResolvedValue({
      text: "mock answer",
      providerKey: "mock",
      modelKey: "mock-safe-v1",
      inputTokens: 0,
      outputTokens: 0,
      costMicrousd: 0,
      evidenceClaims: [],
    }),
  };
}

const input = {
  userId: "user-1",
  threadId: "thread-1",
  clientTurnId: "client-turn-1",
  userText: "기저귀 기록을 알려줘",
  locale: "ko-KR" as const,
  image: null,
};

describe("AI turn runner", () => {
  beforeEach(() => {
    vi.useRealTimers();
  });

  it("builds one immutable CHILD fact bundle and completes once", async () => {
    const store = makeStore("CHILD");
    const provider = makeProvider();

    await expect(runAiTurn(store, provider, input)).resolves.toEqual({
      turnId: "turn-1",
      status: "COMPLETED",
      created: true,
    });

    expect(provider.plan).toHaveBeenCalledOnce();
    expect(store.buildChildFacts).toHaveBeenCalledOnce();
    expect(store.prepareGeneralContext).not.toHaveBeenCalled();
    expect(provider.answer).toHaveBeenCalledWith(expect.objectContaining({
      scope: "CHILD",
      facts: { windows: [] },
    }));
    expect(store.completeTurn).toHaveBeenCalledOnce();
    expect(store.failTurn).not.toHaveBeenCalled();
  });

  it("never calls the CHILD planner or fact builder for GENERAL", async () => {
    const store = makeStore("GENERAL");
    const provider = makeProvider();

    await runAiTurn(store, provider, input);

    expect(provider.plan).not.toHaveBeenCalled();
    expect(store.buildChildFacts).not.toHaveBeenCalled();
    expect(store.prepareGeneralContext).toHaveBeenCalledOnce();
    expect(provider.answer).toHaveBeenCalledWith(expect.objectContaining({
      scope: "GENERAL",
      facts: null,
    }));
  });

  it("keeps image content out of planning and passes it once to the answer", async () => {
    const store = makeStore("CHILD");
    const provider = makeProvider();
    const image = { dataUrl: "data:image/jpeg;base64,test", byteLength: 3, width: 1, height: 1 };

    await runAiTurn(store, provider, { ...input, image });

    expect(store.createTurn).toHaveBeenCalledWith({
      userId: input.userId,
      threadId: input.threadId,
      clientTurnId: input.clientTurnId,
      userText: input.userText,
      locale: input.locale,
    });
    expect(provider.plan).toHaveBeenCalledWith({ locale: input.locale, userText: input.userText });
    expect(provider.answer).toHaveBeenCalledOnce();
    expect(provider.answer).toHaveBeenCalledWith(expect.objectContaining({ image }));
  });

  it("returns an idempotent existing turn without another provider request", async () => {
    const store = makeStore();
    store.createTurn.mockResolvedValue({ turnId: "turn-existing", status: "GENERATING", created: false });
    const provider = makeProvider();

    await expect(runAiTurn(store, provider, input)).resolves.toEqual({
      turnId: "turn-existing",
      status: "GENERATING",
      created: false,
    });

    expect(provider.plan).not.toHaveBeenCalled();
    expect(provider.answer).not.toHaveBeenCalled();
    expect(store.buildChildFacts).not.toHaveBeenCalled();
    expect(store.startGenerating).not.toHaveBeenCalled();
  });

  it("fails closed on an invalid plan without broad fact fallback", async () => {
    const store = makeStore();
    const provider = makeProvider();
    vi.mocked(provider.plan).mockResolvedValue({
      plan: {
        baby_id: "attacker-selected-id",
        windows: ["ROLLING_24H"],
        metrics: [],
        timeline_event_types: [],
        timeline_limit: 0,
        guide_topics: [],
      },
      providerKey: "mock",
      modelKey: "mock-safe-v1",
      inputTokens: 0,
      outputTokens: 0,
      costMicrousd: 0,
    });

    await expect(runAiTurn(store, provider, input)).rejects.toMatchObject({
      code: "AI_INVALID_REQUEST",
    });

    expect(store.buildChildFacts).not.toHaveBeenCalled();
    expect(provider.answer).not.toHaveBeenCalled();
    expect(store.failTurn).toHaveBeenCalledWith({
      userId: "user-1",
      turnId: "turn-1",
      errorCode: "AI_FACT_PLAN_INVALID",
    });
  });

  it("isolates provider failure to one FAILED turn without retries", async () => {
    const store = makeStore();
    const provider = makeProvider();
    vi.mocked(provider.answer).mockRejectedValue(new Error("provider secret detail"));

    await expect(runAiTurn(store, provider, input)).rejects.toEqual(
      new AiRuntimeError("AI_PROVIDER_FAILED", 502),
    );

    expect(provider.answer).toHaveBeenCalledOnce();
    expect(store.failTurn).toHaveBeenCalledOnce();
    expect(store.completeTurn).not.toHaveBeenCalled();
  });

  it("fails closed when a numeric claim has no valid fact evidence", async () => {
    const store = makeStore();
    store.buildChildFacts.mockResolvedValue({
      windows: [{ facts: [{ fact_id: "ROLLING_24H:URINE_COUNT", recorded_count: 3 }] }],
    });
    const provider = makeProvider();
    vi.mocked(provider.answer).mockResolvedValue({
      text: "최근 24시간에 소변 기록은 3회예요.",
      providerKey: "mock",
      modelKey: "mock-safe-v1",
      inputTokens: 0,
      outputTokens: 0,
      costMicrousd: 0,
      evidenceClaims: [],
    });

    await expect(runAiTurn(store, provider, input)).rejects.toMatchObject({ code: "AI_PROVIDER_FAILED" });
    expect(store.completeTurn).not.toHaveBeenCalled();
    expect(store.failTurn).toHaveBeenCalledWith(expect.objectContaining({ errorCode: "AI_EVIDENCE_INVALID" }));
  });

  it("stores a numeric CHILD answer only when its fact link is valid", async () => {
    const store = makeStore();
    store.buildChildFacts.mockResolvedValue({
      windows: [{ facts: [{ fact_id: "ROLLING_24H:URINE_COUNT", recorded_count: 3 }] }],
    });
    const provider = makeProvider();
    const answer = {
      text: "최근 24시간에 소변 기록은 3회예요.",
      providerKey: "mock",
      modelKey: "mock-safe-v1",
      inputTokens: 0,
      outputTokens: 0,
      costMicrousd: 0,
      evidenceClaims: [{ quote: "소변 기록은 3회예요.", factIds: ["ROLLING_24H:URINE_COUNT"] }],
    };
    vi.mocked(provider.answer).mockResolvedValue(answer);

    await expect(runAiTurn(store, provider, input)).resolves.toMatchObject({ status: "COMPLETED" });
    expect(store.completeTurn).toHaveBeenCalledWith({ userId: "user-1", turnId: "turn-1", answer });
  });

  it("reserves paid stages before provider calls and stores combined usage", async () => {
    const store = makeStore();
    const provider = makeProvider();
    provider.providerKey = "openai";
    provider.plannerModelKey = "planner-model";
    provider.answerModelKey = "answer-model";
    provider.plannerCostReservationMicrousd = 10_000;
    provider.answerCostReservationMicrousd = 300_000;
    vi.mocked(provider.plan).mockResolvedValue({
      plan: {
        windows: [],
        metrics: [],
        timeline_event_types: [],
        timeline_limit: 0,
        guide_topics: [],
      },
      providerKey: "openai",
      modelKey: "planner-model",
      inputTokens: 10,
      outputTokens: 2,
      costMicrousd: 5,
    });
    vi.mocked(provider.answer).mockResolvedValue({
      text: "answer",
      evidenceClaims: [],
      providerKey: "openai",
      modelKey: "answer-model",
      inputTokens: 20,
      outputTokens: 4,
      costMicrousd: 50,
    });

    await runAiTurn(store, provider, input);

    expect(store.reserveProviderCost).toHaveBeenNthCalledWith(1, expect.objectContaining({
      stage: "PLANNER",
      costMicrousd: 10_000,
    }));
    expect(store.reserveProviderCost).toHaveBeenNthCalledWith(2, expect.objectContaining({
      stage: "ANSWER",
      costMicrousd: 300_000,
    }));
    expect(store.settleProviderCost).toHaveBeenCalledTimes(2);
    expect(store.completeTurn).toHaveBeenCalledWith(expect.objectContaining({
      answer: expect.objectContaining({ inputTokens: 30, outputTokens: 6, costMicrousd: 55 }),
    }));
  });

  it("does not call a paid provider when cost reservation is rejected", async () => {
    const store = makeStore();
    store.reserveProviderCost.mockRejectedValue(new Error("budget closed"));
    const provider = makeProvider();
    provider.plannerCostReservationMicrousd = 10_000;

    await expect(runAiTurn(store, provider, input)).rejects.toMatchObject({ code: "AI_PROVIDER_FAILED" });
    expect(provider.plan).not.toHaveBeenCalled();
    expect(provider.answer).not.toHaveBeenCalled();
    expect(store.failTurn).toHaveBeenCalledOnce();
  });
});
