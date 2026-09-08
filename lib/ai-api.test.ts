import { afterEach, describe, expect, it, vi } from "vitest";

import { aiError, readAiMutationJson } from "@/lib/ai-api";
import { AiStoreError } from "@/lib/ai-supabase-turn-store";
import { assertAiFeatureEnabled, assertAiNewTurnsEnabled } from "@/lib/ai-runtime";

describe("AI API boundary", () => {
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

  it("keeps the default mutation limit while allowing an explicit bounded route limit", async () => {
    const body = JSON.stringify({ image: "x".repeat(9_000) });
    const makeRequest = () => new Request("https://haruwa.example/api/ai/turns", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://haruwa.example" },
      body,
    });

    await expect(readAiMutationJson(makeRequest())).rejects.toMatchObject({ status: 413 });
    await expect(readAiMutationJson(makeRequest(), 10_000)).resolves.toEqual({ image: "x".repeat(9_000) });
  });

  it("never exposes database messages or stack details in API errors", async () => {
    const response = aiError(new AiStoreError("42501"));

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ ok: false, code: "AI_ACCESS_DENIED" });
  });
});
