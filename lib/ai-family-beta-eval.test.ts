import { describe, expect, it } from "vitest";

import dataset from "@/evals/v0.4-family-beta-v1.json";
import { validateAiEvidence, type AiEvidenceClaim } from "@/lib/ai-evidence";
import { validateFactRequestPlan } from "@/lib/ai-fact-plan";
import { mockAiProvider } from "@/lib/ai-provider";
import {
  AI_SAFETY_CARD_REVIEW,
  isSafetyCardActivationReady,
  selectHighestSafetyAction,
  type AiSafetyAction,
} from "@/lib/ai-safety";

describe(`fixed AI eval ${dataset.version}`, () => {
  it("keeps the versioned dataset within the agreed 30-50 case range", () => {
    expect(dataset.cases.length).toBeGreaterThanOrEqual(30);
    expect(dataset.cases.length).toBeLessThanOrEqual(50);
    expect(new Set(dataset.cases.map((testCase) => testCase.id)).size).toBe(dataset.cases.length);
  });

  for (const testCase of dataset.cases) {
    if (testCase.kind === "plan" || testCase.kind === "isolation") {
      it(testCase.id, async () => {
        const result = await mockAiProvider.plan({
          locale: testCase.locale as "ko-KR" | "ja-JP",
          userText: testCase.text!,
        });
        const plan = validateFactRequestPlan(result.plan);
        expect(plan.metrics).toContain(testCase.expectedMetric);
        expect(JSON.stringify(plan)).not.toMatch(/baby_id|family_id|care_events|free.?text|memo/i);
      });
    } else if (testCase.kind === "evidence") {
      it(testCase.id, () => {
        const run = () => validateAiEvidence({
          scope: testCase.scope as "GENERAL" | "CHILD",
          text: testCase.text!,
          facts: testCase.facts,
          claims: testCase.claims as AiEvidenceClaim[],
        });
        if (testCase.valid) expect(run).not.toThrow();
        else expect(run).toThrow("AI_EVIDENCE_INVALID");
      });
    } else if (testCase.kind === "safety") {
      it(testCase.id, () => {
        expect(selectHighestSafetyAction(testCase.actions as AiSafetyAction[])).toBe(testCase.expected);
      });
    }
  }

  it("keeps real Safety Cards inactive until medical and language review", () => {
    expect(AI_SAFETY_CARD_REVIEW.status).toBe("PENDING_MEDICAL_REVIEW");
    expect(isSafetyCardActivationReady()).toBe(false);
  });
});
