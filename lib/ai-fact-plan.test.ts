import { describe, expect, it } from "vitest";
import {
  AI_FACT_METRICS,
  AI_FACT_WINDOWS,
  AI_GUIDE_TOPICS,
  AI_TIMELINE_EVENT_TYPES,
  AiFactPlanValidationError,
  validateFactRequestPlan,
} from "./ai-fact-plan";

const emptyPlan = {
  windows: [],
  metrics: [],
  timeline_event_types: [],
  timeline_limit: 0,
  guide_topics: [],
};

function expectCode(input: unknown, code: AiFactPlanValidationError["code"]) {
  try {
    validateFactRequestPlan(input);
    throw new Error("expected validation to fail");
  } catch (error) {
    expect(error).toBeInstanceOf(AiFactPlanValidationError);
    expect((error as AiFactPlanValidationError).code).toBe(code);
  }
}

describe("FactRequestPlan validation", () => {
  it("accepts an empty plan when a CHILD question needs no stored records", () => {
    expect(validateFactRequestPlan(emptyPlan)).toEqual(emptyPlan);
  });

  it("accepts only bounded allowlisted windows, metrics, timeline types, and guide topics", () => {
    const plan = {
      windows: [...AI_FACT_WINDOWS],
      metrics: [...AI_FACT_METRICS],
      timeline_event_types: [...AI_TIMELINE_EVENT_TYPES],
      timeline_limit: 20,
      guide_topics: [...AI_GUIDE_TOPICS],
    };

    expect(validateFactRequestPlan(plan)).toEqual(plan);
  });

  it.each(["baby_id", "babyId", "family_id", "sql", "filter", "table"])(
    "rejects the untrusted field %s rather than forwarding it to the database",
    (field) => expectCode({ ...emptyPlan, [field]: "attacker-controlled" }, "AI_FACT_PLAN_UNKNOWN_FIELD"),
  );

  it("rejects unknown enum values", () => {
    expectCode({ ...emptyPlan, windows: ["ALL_TIME"] }, "AI_FACT_PLAN_INVALID_WINDOW");
    expectCode({ ...emptyPlan, metrics: ["BABY_NAME"] }, "AI_FACT_PLAN_INVALID_METRIC");
    expectCode({ ...emptyPlan, timeline_event_types: ["OBSERVATION"], timeline_limit: 1 }, "AI_FACT_PLAN_INVALID_TIMELINE_TYPE");
    expectCode({ ...emptyPlan, guide_topics: ["FREEFORM_QUERY"] }, "AI_FACT_PLAN_INVALID_GUIDE_TOPIC");
  });

  it("rejects duplicate values and over-limit arrays", () => {
    expectCode({ ...emptyPlan, windows: ["ROLLING_24H", "ROLLING_24H"] }, "AI_FACT_PLAN_DUPLICATE_VALUE");
    expectCode({ ...emptyPlan, windows: Array(5).fill("ROLLING_24H") }, "AI_FACT_PLAN_LIMIT_EXCEEDED");
  });

  it("requires a window for any health record request", () => {
    expectCode({ ...emptyPlan, metrics: ["FEEDING_COUNT"] }, "AI_FACT_PLAN_WINDOW_REQUIRED");
    expectCode(
      { ...emptyPlan, timeline_event_types: ["FEEDING"], timeline_limit: 2 },
      "AI_FACT_PLAN_WINDOW_REQUIRED",
    );
  });

  it("keeps timeline type and limit presence consistent", () => {
    expectCode({ ...emptyPlan, timeline_limit: 1 }, "AI_FACT_PLAN_TIMELINE_LIMIT_INVALID");
    expectCode(
      { ...emptyPlan, windows: ["ROLLING_24H"], timeline_event_types: ["FEEDING"] },
      "AI_FACT_PLAN_TIMELINE_LIMIT_INVALID",
    );
    expectCode({ ...emptyPlan, timeline_limit: 1.5 }, "AI_FACT_PLAN_TIMELINE_LIMIT_INVALID");
    expectCode({ ...emptyPlan, timeline_limit: 21 }, "AI_FACT_PLAN_TIMELINE_LIMIT_INVALID");
  });

  it("requires the exact schema and rejects oversized payloads", () => {
    const missingField = {
      windows: [],
      metrics: [],
      timeline_event_types: [],
      timeline_limit: 0,
    };
    expectCode(missingField, "AI_FACT_PLAN_INVALID_SHAPE");
    expectCode({ ...emptyPlan, padding: "x".repeat(4_096) }, "AI_FACT_PLAN_TOO_LARGE");
  });
});
