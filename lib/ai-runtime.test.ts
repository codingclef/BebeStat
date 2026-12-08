import { describe, expect, it } from "vitest";
import { isUuid } from "./ai-runtime";

describe("isUuid", () => {
  it("accepts the UUID v7 identifiers generated for BebeStat records", () => {
    expect(isUuid("01990fc8-9a53-7d42-8b27-86f765b7e7bd")).toBe(true);
    expect(isUuid("not-a-uuid")).toBe(false);
  });
});
