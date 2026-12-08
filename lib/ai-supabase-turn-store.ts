import { createAdminClient } from "@/lib/supabase-server";
import type { AiProviderAnswer } from "@/lib/ai-provider";
import type { AiProviderUsage } from "@/lib/ai-provider";
import { AI_CONSENT_VERSION, type AiLocale, type AiThreadScope, type AiTurnStatus } from "@/lib/ai-runtime";
import type { AiTurnStore } from "@/lib/ai-turn-runner";

type AdminClient = ReturnType<typeof createAdminClient>;

export class AiStoreError extends Error {
  constructor(public readonly databaseCode: string | null) {
    super("AI_STORE_OPERATION_FAILED");
    this.name = "AiStoreError";
  }
}

function firstRow<T>(data: T | T[] | null): T | null {
  if (Array.isArray(data)) return data[0] ?? null;
  return data;
}

function assertRow<T>(data: T | T[] | null, error: { code?: string } | null): T {
  if (error || data === null) throw new AiStoreError(error?.code ?? null);
  const row = firstRow(data);
  if (!row) throw new AiStoreError(null);
  return row;
}

export class SupabaseAiTurnStore implements AiTurnStore {
  constructor(private readonly client: AdminClient) {}

  async getThreadContext(input: { userId: string; threadId: string }) {
    const { data, error } = await this.client.rpc("bebestat_ai_thread_context", {
      p_user_id: input.userId,
      p_thread_id: input.threadId,
    });
    const row = assertRow<{ scope: AiThreadScope }>(data, error);
    return { scope: row.scope };
  }

  async createTurn(input: {
    userId: string;
    threadId: string;
    clientTurnId: string;
    userText: string;
    locale: AiLocale;
  }) {
    const { data, error } = await this.client.rpc("bebestat_ai_create_turn", {
      p_user_id: input.userId,
      p_thread_id: input.threadId,
      p_client_turn_id: input.clientTurnId,
      p_user_text: input.userText,
      p_locale: input.locale,
      p_consent_version: AI_CONSENT_VERSION,
    });
    const row = assertRow<{ turn_id: string; status: AiTurnStatus; created: boolean }>(data, error);
    return { turnId: row.turn_id, status: row.status, created: row.created };
  }

  async prepareGeneralContext(input: { userId: string; turnId: string }) {
    const { error } = await this.client.rpc("bebestat_ai_prepare_general_turn", {
      p_user_id: input.userId,
      p_turn_id: input.turnId,
    });
    if (error) throw new AiStoreError(error.code ?? null);
  }

  async buildChildFacts(input: { userId: string; turnId: string; plan: unknown }) {
    const { data, error } = await this.client.rpc("bebestat_ai_build_turn_facts", {
      p_user_id: input.userId,
      p_turn_id: input.turnId,
      p_plan: input.plan,
    });
    if (error || data === null) throw new AiStoreError(error?.code ?? null);
    return data;
  }

  async reserveProviderCost(input: {
    userId: string;
    turnId: string;
    stage: "PLANNER" | "ANSWER";
    providerKey: string;
    modelKey: string;
    costMicrousd: number;
  }) {
    const { error } = await this.client.rpc("bebestat_ai_reserve_provider_cost", {
      p_user_id: input.userId,
      p_turn_id: input.turnId,
      p_stage: input.stage,
      p_provider_key: input.providerKey,
      p_model_key: input.modelKey,
      p_reserved_cost_microusd: input.costMicrousd,
    });
    if (error) throw new AiStoreError(error.code ?? null);
  }

  async settleProviderCost(input: {
    userId: string;
    turnId: string;
    stage: "PLANNER" | "ANSWER";
    usage: AiProviderUsage;
  }) {
    const { error } = await this.client.rpc("bebestat_ai_settle_provider_cost", {
      p_user_id: input.userId,
      p_turn_id: input.turnId,
      p_stage: input.stage,
      p_provider_key: input.usage.providerKey,
      p_model_key: input.usage.modelKey,
      p_input_tokens: input.usage.inputTokens,
      p_output_tokens: input.usage.outputTokens,
      p_actual_cost_microusd: input.usage.costMicrousd,
    });
    if (error) throw new AiStoreError(error.code ?? null);
  }

  async startGenerating(input: {
    userId: string;
    turnId: string;
    providerKey: string;
    modelKey: string;
  }) {
    const { error } = await this.client.rpc("bebestat_ai_start_turn_generation", {
      p_user_id: input.userId,
      p_turn_id: input.turnId,
      p_provider_key: input.providerKey,
      p_model_key: input.modelKey,
    });
    if (error) throw new AiStoreError(error.code ?? null);
  }

  async completeTurn(input: { userId: string; turnId: string; answer: AiProviderAnswer }) {
    const { error } = await this.client.rpc("bebestat_ai_complete_turn", {
      p_user_id: input.userId,
      p_turn_id: input.turnId,
      p_assistant_content: input.answer.text,
      p_input_tokens: input.answer.inputTokens,
      p_output_tokens: input.answer.outputTokens,
      p_cost_microusd: input.answer.costMicrousd,
      p_evidence_claims: input.answer.evidenceClaims,
    });
    if (error) throw new AiStoreError(error.code ?? null);
  }

  async failTurn(input: { userId: string; turnId: string; errorCode: string }) {
    const { error } = await this.client.rpc("bebestat_ai_fail_turn", {
      p_user_id: input.userId,
      p_turn_id: input.turnId,
      p_error_code: input.errorCode,
    });
    if (error) throw new AiStoreError(error.code ?? null);
  }
}
