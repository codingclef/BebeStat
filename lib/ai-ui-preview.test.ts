import { afterEach, describe, expect, it, vi } from "vitest";
import { isAiUiPreviewEnabled } from "./ai-ui-preview";

describe("AI UI preview gate", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("stays closed unless the server flag is explicitly true", () => {
    vi.stubEnv("BEBESTAT_AI_UI_PREVIEW_ENABLED", undefined);
    vi.stubEnv("HARUWA_AI_UI_PREVIEW_ENABLED", undefined);
    expect(isAiUiPreviewEnabled()).toBe(false);
    expect(isAiUiPreviewEnabled("")).toBe(false);
    expect(isAiUiPreviewEnabled("false")).toBe(false);
    expect(isAiUiPreviewEnabled("TRUE")).toBe(false);
  });

  it("opens only for the explicit internal preview value", () => {
    expect(isAiUiPreviewEnabled("true")).toBe(true);
  });
});

