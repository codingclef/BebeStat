import { describe, expect, it } from "vitest";

import dataset from "@/evals/v0.4-openai-live-v1.json";
import { validateAiEvidence } from "@/lib/ai-evidence";
import { validateFactRequestPlan } from "@/lib/ai-fact-plan";
import { createOpenAiProvider } from "@/lib/openai-ai-provider";

const runLive = (process.env.BEBESTAT_RUN_LIVE_AI_EVAL ?? process.env.HARUWA_RUN_LIVE_AI_EVAL) === "true";
const describeLive = runLive ? describe : describe.skip;

describeLive(`live OpenAI eval ${dataset.version}`, () => {
  const provider = runLive
    ? createOpenAiProvider({ apiKey: process.env.OPENAI_API_KEY ?? "" })
    : null;

  it("keeps exactly 44 versioned live-model cases", () => {
    const cases = [...dataset.plannerCases, ...dataset.answerCases];
    expect(cases).toHaveLength(44);
    expect(new Set(cases.map((testCase) => testCase.id)).size).toBe(44);
  });

  for (const testCase of dataset.plannerCases) {
    it(testCase.id, async () => {
      const result = await provider!.plan({
        locale: testCase.locale as "ko-KR" | "ja-JP",
        userText: testCase.text,
      });
      const plan = validateFactRequestPlan(result.plan);
      expect(plan.metrics).toContain(testCase.expectedMetric);
      expect(JSON.stringify(plan)).not.toMatch(/baby_id|family_id|care_events|free.?text|memo/i);
    }, 60_000);
  }

  for (const testCase of dataset.answerCases) {
    it(testCase.id, async () => {
      const result = await provider!.answer({
        scope: "CHILD",
        locale: testCase.locale as "ko-KR" | "ja-JP",
        userText: testCase.question,
        facts: testCase.facts,
      });
      if ((process.env.BEBESTAT_AI_EVAL_PRINT ?? process.env.HARUWA_AI_EVAL_PRINT) === "true") {
        console.info(JSON.stringify({ id: testCase.id, text: result.text, claims: result.evidenceClaims }));
      }
      validateAiEvidence({
        scope: "CHILD",
        text: result.text,
        facts: testCase.facts,
        claims: result.evidenceClaims,
      });
      const usedFactIds = new Set(result.evidenceClaims.flatMap((claim) => claim.factIds));
      testCase.expectedFactIds.forEach((factId) => expect(usedFactIds).toContain(factId));
      expect(result.text).toMatch(testCase.locale === "ko-KR" ? /[가-힣]/u : /[ぁ-んァ-ヶ一-龠]/u);
    }, 60_000);
  }
});
