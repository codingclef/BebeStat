import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { aiError, readAiMutationJson } from "@/lib/ai-api";
import { AiStoreError } from "@/lib/ai-supabase-turn-store";
import { assertAiFeatureEnabled, assertAiNewTurnsEnabled } from "@/lib/ai-runtime";

describe("AI API boundary", () => {
  beforeEach(() => {
    vi.stubEnv("BEBESTAT_AI_FEATURE_ENABLED", undefined);
    vi.stubEnv("BEBESTAT_AI_NEW_TURNS_ENABLED", undefined);
    vi.stubEnv("BEBESTAT_AI_PROVIDER", undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("stays unavailable unless the feature and a supported provider are explicit", () => {
    vi.stubEnv("HARUWA_AI_FEATURE_ENABLED", "true");
    vi.stubEnv("HARUWA_AI_NEW_TURNS_ENABLED", "true");
    vi.stubEnv("HARUWA_AI_PROVIDER", "unsupported");

    expect(() => assertAiFeatureEnabled()).toThrowError(expect.objectContaining({
      code: "AI_NOT_AVAILABLE",
    }));
  });

  it("accepts the evaluated OpenAI provider only when explicitly enabled", () => {
    vi.stubEnv("HARUWA_AI_FEATURE_ENABLED", "true");
    vi.stubEnv("HARUWA_AI_PROVIDER", "openai");

    expect(assertAiFeatureEnabled()).toMatchObject({ featureEnabled: true, provider: "openai" });
  });

  it("lets the kill switch block only new turns after the hidden feature is enabled", () => {
    vi.stubEnv("HARUWA_AI_FEATURE_ENABLED", "true");
    vi.stubEnv("HARUWA_AI_PROVIDER", "mock");
    vi.stubEnv("HARUWA_AI_NEW_TURNS_ENABLED", "false");

    expect(assertAiFeatureEnabled()).toMatchObject({ featureEnabled: true, provider: "mock" });
    expect(() => assertAiNewTurnsEnabled()).toThrowError(expect.objectContaining({
      code: "AI_NEW_TURNS_DISABLED",
    }));
  });

  it("honors an explicit BebeStat setting over an enabled legacy flag", () => {
    vi.stubEnv("HARUWA_AI_FEATURE_ENABLED", "true");
    vi.stubEnv("HARUWA_AI_PROVIDER", "mock");
    vi.stubEnv("BEBESTAT_AI_FEATURE_ENABLED", "false");

    expect(() => assertAiFeatureEnabled()).toThrowError(expect.objectContaining({
      code: "AI_NOT_AVAILABLE",
    }));
  });

  it("rejects cross-origin mutation requests before parsing the payload", async () => {
    const request = new Request("https://haruwa.example/api/ai/turns", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://attacker.example",
      },
      body: JSON.stringify({ secret: "must-not-be-processed" }),
    });

    await expect(readAiMutationJson(request)).rejects.toMatchObject({
      code: "AI_REQUEST_REJECTED",
      status: 403,
    });
  });

  it("never exposes database messages or stack details in API errors", async () => {
    const response = aiError(new AiStoreError("42501"));

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ ok: false, code: "AI_ACCESS_DENIED" });
  });
});
