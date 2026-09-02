import { describe, expect, it } from "vitest";
import { isAiUiPreviewEnabled } from "./ai-ui-preview";

describe("AI UI preview gate", () => {
  it("stays closed unless the server flag is explicitly true", () => {
    expect(isAiUiPreviewEnabled()).toBe(false);
    expect(isAiUiPreviewEnabled("")).toBe(false);
    expect(isAiUiPreviewEnabled("false")).toBe(false);
    expect(isAiUiPreviewEnabled("TRUE")).toBe(false);
  });

  it("opens only for the explicit internal preview value", () => {
    expect(isAiUiPreviewEnabled("true")).toBe(true);
  });
});

