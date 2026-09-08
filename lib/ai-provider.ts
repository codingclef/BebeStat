import type { FactRequestPlan } from "@/lib/ai-fact-plan";
import type { AiEvidenceClaim } from "@/lib/ai-evidence";
import type { AiImageInput } from "@/lib/ai-image";
import type { AiLocale, AiThreadScope } from "@/lib/ai-runtime";

export type AiProviderAnswer = {
  text: string;
  evidenceClaims: AiEvidenceClaim[];
} & AiProviderUsage;

export type AiProviderUsage = {
  providerKey: string;
  modelKey: string;
  inputTokens: number;
  outputTokens: number;
  costMicrousd: number;
};

export type AiProviderPlan = {
  plan: unknown;
} & AiProviderUsage;

export type AiProvider = {
  providerKey: string;
  plannerModelKey: string;
  answerModelKey: string;
  plannerCostReservationMicrousd: number;
  answerCostReservationMicrousd: number;
  plan(input: {
    locale: AiLocale;
    userText: string;
  }): Promise<AiProviderPlan>;
  answer(input: {
    scope: AiThreadScope;
    locale: AiLocale;
    userText: string;
    facts: unknown | null;
    image?: AiImageInput | null;
  }): Promise<AiProviderAnswer>;
};

const EMPTY_PLAN: FactRequestPlan = {
  windows: [],
  metrics: [],
  timeline_event_types: [],
  timeline_limit: 0,
  guide_topics: [],
};

function includesAny(text: string, terms: readonly string[]) {
  const normalized = text.toLocaleLowerCase();
  return terms.some((term) => normalized.includes(term));
}

function mockPlan(userText: string): FactRequestPlan {
  const windows: FactRequestPlan["windows"] = ["ROLLING_24H"];

  if (includesAny(userText, ["수유", "모유", "분유", "젖병", "授乳", "母乳", "ミルク", "哺乳瓶"])) {
    return {
      windows,
      metrics: ["FEEDING_COUNT", "BREAST_COUNT", "BOTTLE_COUNT", "BOTTLE_ML", "BREASTFEEDING_SECONDS"],
      timeline_event_types: ["FEEDING"],
      timeline_limit: 10,
      guide_topics: ["FEEDING"],
    };
  }
  if (includesAny(userText, ["소변", "대변", "기저귀", "배변", "おしっこ", "うんち", "尿", "便", "おむつ"])) {
    return {
      windows,
      metrics: ["URINE_COUNT", "STOOL_COUNT"],
      timeline_event_types: ["DIAPER"],
      timeline_limit: 10,
      guide_topics: ["DIAPER"],
    };
  }
  if (includesAny(userText, ["수면", "잠", "낮잠", "睡眠", "寝", "昼寝"])) {
    return {
      windows,
      metrics: ["SLEEP_SECONDS"],
      timeline_event_types: ["SLEEP"],
      timeline_limit: 10,
      guide_topics: ["SLEEP"],
    };
  }
  if (includesAny(userText, ["체중", "몸무게", "体重"])) {
    return {
      windows: ["ROLLING_72H"],
      metrics: ["LATEST_WEIGHT"],
      timeline_event_types: ["MEASUREMENT"],
      timeline_limit: 10,
      guide_topics: ["WEIGHT"],
    };
  }
  if (includesAny(userText, ["체온", "열", "발열", "体温", "発熱", "熱"])) {
    return {
      windows,
      metrics: ["TEMPERATURE_RANGE"],
      timeline_event_types: ["MEASUREMENT"],
      timeline_limit: 10,
      guide_topics: ["TEMPERATURE"],
    };
  }
  return EMPTY_PLAN;
}

export const mockAiProvider: AiProvider = {
  providerKey: "mock",
  plannerModelKey: "mock-safe-v1",
  answerModelKey: "mock-safe-v1",
  plannerCostReservationMicrousd: 0,
  answerCostReservationMicrousd: 0,
  async plan({ userText }) {
    return {
      plan: mockPlan(userText),
      providerKey: "mock",
      modelKey: "mock-safe-v1",
      inputTokens: 0,
      outputTokens: 0,
      costMicrousd: 0,
    };
  },
  async answer({ scope, locale }) {
    const text = locale === "ja-JP"
      ? scope === "CHILD"
        ? "これは子どもの記録スナップショットとの接続を確認するための内部モック応答です。実際のAI回答はまだ有効になっていません。"
        : "これは内部検証用のモック応答です。実際のAI回答はまだ有効になっていません。"
      : scope === "CHILD"
        ? "아이 기록 스냅샷 연결을 확인하기 위한 내부 mock 응답입니다. 실제 AI 답변은 아직 활성화되지 않았어요."
        : "내부 검증용 mock 응답입니다. 실제 AI 답변은 아직 활성화되지 않았어요.";

    return {
      text,
      providerKey: "mock",
      modelKey: "mock-safe-v1",
      inputTokens: 0,
      outputTokens: 0,
      costMicrousd: 0,
      evidenceClaims: [],
    };
  },
};
